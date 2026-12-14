import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  ChevronDown,
  ChevronRight,
  Copy,
  FilePlus2,
  FolderInput,
  FolderOpen,
  FolderOutput,
  GripVertical,
  MoreHorizontal,
  Music2,
  Pencil,
  Play,
  RefreshCw,
  Search,
  TextCursorInput,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  DiscoveredSheetItem,
  isTauriRuntime,
  ManagedSheetItem,
  openSheetsFolder,
} from "@/bridge/platform";
import { BUILTIN_SAMPLES, BuiltInSampleMeta } from "@/core/sampleSheets";
import { PITCH_LEVEL_NAMES } from "@/core/skyTheory";
import { useStudioStore } from "@/store/studioStore";
import { RibbonMiniBow } from "@/themes/ThemeArtwork";
import { useEffectiveTheme } from "@/themes/useEffectiveTheme";
import {
  ConfirmDeleteSheetDialog,
  ContextMenuEntry,
  SheetContextMenu,
} from "@/components/SheetContextMenu";

interface LibrarySidebarProps {
  onOpenSheet: () => void;
  onSelectManaged: (item: ManagedSheetItem, openInEdit?: boolean) => void;
  onSelectDiscovered: (item: DiscoveredSheetItem, openInEdit?: boolean) => void;
  onCopyDiscoveredToLibrary: (item: DiscoveredSheetItem) => void;
  onCopyBuiltinToLibrary: (item: BuiltInSampleMeta) => void;
}

type ContextTarget =
  | { kind: "managed"; item: ManagedSheetItem; x: number; y: number }
  | { kind: "builtin"; item: BuiltInSampleMeta; x: number; y: number }
  | { kind: "discovered"; item: DiscoveredSheetItem; x: number; y: number };

interface ActiveDragState {
  fileName: string;
  displayName: string;
  clientX: number;
  clientY: number;
  dropIndex: number;
}

function formatBadgeLabel(format: string): string {
  const lower = format.toLowerCase();
  if (lower === "skytune") return ".skytune";
  if (lower === "json") return "JSON";
  if (lower === "txt") return "TXT";
  return lower.toUpperCase();
}

/**
 * Collapsible Left Library Panel:
 * - Primary `sheets/` Managed Library (auto-copied on open/drop, drag-to-reorder, right-click menu, rename, duplicate, delete)
 * - Built-in Sample & Auto-Discovered Repo Sheets (with one-click copy into `sheets/`)
 */
export const LibrarySidebar: React.FC<LibrarySidebarProps> = ({
  onOpenSheet,
  onSelectManaged,
  onSelectDiscovered,
  onCopyDiscoveredToLibrary,
  onCopyBuiltinToLibrary,
}) => {
  const activeSheetId = useStudioStore((s) => s.activeSheetId);
  const managedSheets = useStudioStore((s) => s.managedSheets);
  const sheetsDir = useStudioStore((s) => s.sheetsDir);
  const discoveredSheets = useStudioStore((s) => s.discoveredSheets);

  const loadSheet = useStudioStore((s) => s.loadSheet);
  const setActiveTab = useStudioStore((s) => s.setActiveTab);
  const clearOriginalAudio = useStudioStore((s) => s.clearOriginalAudio);
  const createNewSheet = useStudioStore((s) => s.createNewSheet);
  const hydrateManagedSheets = useStudioStore((s) => s.hydrateManagedSheets);
  const reorderManagedSheets = useStudioStore((s) => s.reorderManagedSheets);
  const moveManagedSheet = useStudioStore((s) => s.moveManagedSheet);
  const renameManagedSheet = useStudioStore((s) => s.renameManagedSheet);
  const duplicateManagedSheet = useStudioStore((s) => s.duplicateManagedSheet);
  const deleteManagedSheet = useStudioStore((s) => s.deleteManagedSheet);
  const setToast = useStudioStore((s) => s.setToast);

  const { theme, showDecorations } = useEffectiveTheme();
  const useRibbonBadge = theme.buttonLogos.activeTrackBadge === "mini-bow";
  const inTauri = isTauriRuntime();

  const [query, setQuery] = useState("");
  const [managedExpanded, setManagedExpanded] = useState(true);
  const [builtinExpanded, setBuiltinExpanded] = useState(true);
  const [repoExpanded, setRepoExpanded] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [contextTarget, setContextTarget] = useState<ContextTarget | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<ManagedSheetItem | null>(null);

  const [renamingFileName, setRenamingFileName] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const renameCommittedRef = useRef(false);

  // Pointer-based drag-and-drop reorder state (isolated from OS file drop)
  const itemRowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const suppressClickRef = useRef(false);
  const [dragState, setDragState] = useState<ActiveDragState | null>(null);
  const dragStateRef = useRef<ActiveDragState | null>(null);

  const normQuery = query.trim().toLowerCase();
  const canReorder = !normQuery && managedSheets.length > 1 && renamingFileName === null;

  const filteredManaged = useMemo(() => {
    if (!normQuery) return managedSheets;
    return managedSheets.filter(
      (m) =>
        m.displayName.toLowerCase().includes(normQuery) ||
        m.fileName.toLowerCase().includes(normQuery) ||
        m.format.toLowerCase().includes(normQuery)
    );
  }, [managedSheets, normQuery]);

  const filteredBuiltins = useMemo(() => {
    if (!normQuery) return BUILTIN_SAMPLES;
    return BUILTIN_SAMPLES.filter(
      (b) =>
        b.title.toLowerCase().includes(normQuery) ||
        b.subtitle.toLowerCase().includes(normQuery) ||
        b.sourceTag.toLowerCase().includes(normQuery)
    );
  }, [normQuery]);

  const filteredDiscovered = useMemo(() => {
    if (!normQuery) return discoveredSheets;
    return discoveredSheets.filter(
      (d) =>
        d.name.toLowerCase().includes(normQuery) ||
        d.category.toLowerCase().includes(normQuery)
    );
  }, [discoveredSheets, normQuery]);

  // Focus & select inline rename input when activated
  useEffect(() => {
    if (!renamingFileName) return;
    renameCommittedRef.current = false;
    const id = window.requestAnimationFrame(() => {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    });
    return () => window.cancelAnimationFrame(id);
  }, [renamingFileName]);

  const startInlineRename = useCallback((item: ManagedSheetItem) => {
    setRenamingFileName(item.fileName);
    setRenameDraft(item.displayName);
  }, []);

  const commitInlineRename = useCallback(async () => {
    if (!renamingFileName || renameCommittedRef.current) return;
    renameCommittedRef.current = true;
    const targetFile = renamingFileName;
    const trimmed = renameDraft.trim();
    const existing = managedSheets.find((m) => m.fileName === targetFile);
    setRenamingFileName(null);

    if (!trimmed || (existing && trimmed === existing.displayName)) {
      return;
    }
    try {
      const updated = await renameManagedSheet(targetFile, trimmed);
      if (updated) {
        setToast(`已重命名为：${updated.displayName}`);
      }
    } catch (err) {
      setToast(`重命名失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }, [renamingFileName, renameDraft, managedSheets, renameManagedSheet, setToast]);

  const cancelInlineRename = useCallback(() => {
    renameCommittedRef.current = true;
    setRenamingFileName(null);
  }, []);

  const handleRefreshLibrary = async () => {
    setRefreshing(true);
    try {
      await hydrateManagedSheets();
      setToast("已刷新 sheets 曲库");
    } finally {
      window.setTimeout(() => setRefreshing(false), 260);
    }
  };

  const handleOpenFolder = async (selectFile?: string) => {
    const ok = await openSheetsFolder(selectFile);
    if (!ok) {
      setToast(inTauri ? "无法打开 sheets 目录" : "仅桌面端支持打开本地 sheets 目录");
    }
  };

  const handleMove = useCallback(
    async (fileName: string, direction: "up" | "down" | "top" | "bottom") => {
      try {
        await moveManagedSheet(fileName, direction);
      } catch (err) {
        setToast(`调整顺序失败：${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [moveManagedSheet, setToast]
  );

  const handleDuplicate = useCallback(
    async (item: ManagedSheetItem) => {
      try {
        const copy = await duplicateManagedSheet(item.fileName);
        if (copy) {
          setToast(`已创建副本：${copy.displayName}`);
        }
      } catch (err) {
        setToast(`复制副本失败：${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [duplicateManagedSheet, setToast]
  );

  const handleConfirmDelete = useCallback(async () => {
    if (!confirmDelete) return;
    const target = confirmDelete;
    setConfirmDelete(null);
    try {
      await deleteManagedSheet(target.fileName);
      setToast(`已删除曲谱：${target.displayName}`);
    } catch (err) {
      setToast(`删除失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }, [confirmDelete, deleteManagedSheet, setToast]);

  // Compute drop index among visible managed items from pointer Y
  const computeDropIndex = useCallback(
    (clientY: number): number => {
      for (let i = 0; i < managedSheets.length; i++) {
        const el = itemRowRefs.current.get(managedSheets[i].fileName);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (clientY < rect.top + rect.height / 2) {
          return i;
        }
      }
      return managedSheets.length;
    },
    [managedSheets]
  );

  const handleItemPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    item: ManagedSheetItem
  ) => {
    if (e.button !== 0 || !canReorder) return;
    const targetEl = e.target as HTMLElement | null;
    if (targetEl?.closest("[data-no-drag='true']")) return;

    const startX = e.clientX;
    const startY = e.clientY;
    let started = false;

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!started) {
        if (Math.hypot(dx, dy) < 5) return;
        started = true;
        setContextTarget(null);
      }
      const dropIndex = computeDropIndex(ev.clientY);
      const next: ActiveDragState = {
        fileName: item.fileName,
        displayName: item.displayName,
        clientX: ev.clientX,
        clientY: ev.clientY,
        dropIndex,
      };
      dragStateRef.current = next;
      setDragState(next);
    };

    const finish = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);

      const finalDrag = dragStateRef.current;
      dragStateRef.current = null;
      setDragState(null);

      if (started && finalDrag) {
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 120);

        const list = useStudioStore.getState().managedSheets;
        const oldIdx = list.findIndex((m) => m.fileName === finalDrag.fileName);
        if (oldIdx !== -1) {
          const targetIdx =
            finalDrag.dropIndex > oldIdx ? finalDrag.dropIndex - 1 : finalDrag.dropIndex;
          if (targetIdx !== oldIdx && targetIdx >= 0 && targetIdx < list.length) {
            const names = list.map((m) => m.fileName);
            const [moved] = names.splice(oldIdx, 1);
            names.splice(targetIdx, 0, moved);
            void reorderManagedSheets(names).catch((err) => {
              setToast(`排序保存失败：${err instanceof Error ? err.message : String(err)}`);
            });
          }
        }
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
  };

  // Sidebar keyboard shortcuts for active managed sheet (F2 rename, Alt+Up/Down reorder)
  const handleSidebarKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") return;
    if (!activeSheetId.startsWith("sheet:")) return;
    const activeItem = managedSheets.find((m) => m.id === activeSheetId);
    if (!activeItem) return;

    if (e.key === "F2") {
      e.preventDefault();
      startInlineRename(activeItem);
    } else if (e.altKey && e.key === "ArrowUp") {
      e.preventDefault();
      void handleMove(activeItem.fileName, "up");
    } else if (e.altKey && e.key === "ArrowDown") {
      e.preventDefault();
      void handleMove(activeItem.fileName, "down");
    }
  };

  // Build context menu entries based on right-clicked item kind
  const contextEntries: ContextMenuEntry[] = useMemo(() => {
    if (!contextTarget) return [];

    if (contextTarget.kind === "managed") {
      const item = contextTarget.item;
      const idx = managedSheets.findIndex((m) => m.fileName === item.fileName);
      const isFirst = idx <= 0;
      const isLast = idx === -1 || idx >= managedSheets.length - 1;

      const entries: ContextMenuEntry[] = [
        {
          type: "item",
          id: "play",
          label: "加载并试听",
          icon: <Play className="h-3.5 w-3.5" />,
          onSelect: () => onSelectManaged(item, false),
        },
        {
          type: "item",
          id: "edit",
          label: "在编辑器中打开",
          icon: <Pencil className="h-3.5 w-3.5" />,
          onSelect: () => onSelectManaged(item, true),
        },
        { type: "divider", id: "d1" },
        {
          type: "item",
          id: "rename",
          label: "重命名",
          icon: <TextCursorInput className="h-3.5 w-3.5" />,
          shortcut: "F2",
          onSelect: () => startInlineRename(item),
        },
        {
          type: "item",
          id: "duplicate",
          label: "创建副本",
          icon: <Copy className="h-3.5 w-3.5" />,
          onSelect: () => void handleDuplicate(item),
        },
        { type: "divider", id: "d2" },
        {
          type: "item",
          id: "move-top",
          label: "移至顶部",
          icon: <ArrowUpToLine className="h-3.5 w-3.5" />,
          disabled: isFirst,
          onSelect: () => void handleMove(item.fileName, "top"),
        },
        {
          type: "item",
          id: "move-up",
          label: "上移一位",
          icon: <ArrowUp className="h-3.5 w-3.5" />,
          shortcut: "Alt+↑",
          disabled: isFirst,
          onSelect: () => void handleMove(item.fileName, "up"),
        },
        {
          type: "item",
          id: "move-down",
          label: "下移一位",
          icon: <ArrowDown className="h-3.5 w-3.5" />,
          shortcut: "Alt+↓",
          disabled: isLast,
          onSelect: () => void handleMove(item.fileName, "down"),
        },
        {
          type: "item",
          id: "move-bottom",
          label: "移至底部",
          icon: <ArrowDownToLine className="h-3.5 w-3.5" />,
          disabled: isLast,
          onSelect: () => void handleMove(item.fileName, "bottom"),
        },
      ];

      if (inTauri) {
        entries.push(
          { type: "divider", id: "d3" },
          {
            type: "item",
            id: "reveal",
            label: "在文件夹中显示",
            icon: <FolderOutput className="h-3.5 w-3.5" />,
            onSelect: () => void handleOpenFolder(item.fileName),
          }
        );
      }

      entries.push(
        { type: "divider", id: "d4" },
        {
          type: "item",
          id: "delete",
          label: "删除曲谱",
          icon: <Trash2 className="h-3.5 w-3.5" />,
          danger: true,
          onSelect: () => setConfirmDelete(item),
        }
      );

      return entries;
    }

    if (contextTarget.kind === "builtin") {
      const item = contextTarget.item;
      return [
        {
          type: "item",
          id: "play",
          label: "加载并试听",
          icon: <Play className="h-3.5 w-3.5" />,
          onSelect: () => {
            clearOriginalAudio();
            loadSheet(item.load(), item.id);
          },
        },
        {
          type: "item",
          id: "edit",
          label: "在编辑器中打开",
          icon: <Pencil className="h-3.5 w-3.5" />,
          onSelect: () => {
            clearOriginalAudio();
            loadSheet(item.load(), item.id);
            setActiveTab("edit");
          },
        },
        { type: "divider", id: "d1" },
        {
          type: "item",
          id: "copy-to-lib",
          label: "复制到我的曲库 (sheets)",
          icon: <FolderInput className="h-3.5 w-3.5" />,
          onSelect: () => onCopyBuiltinToLibrary(item),
        },
      ];
    }

    const item = contextTarget.item;
    return [
      {
        type: "item",
        id: "play",
        label: "加载并试听",
        icon: <Play className="h-3.5 w-3.5" />,
        onSelect: () => onSelectDiscovered(item, false),
      },
      {
        type: "item",
        id: "edit",
        label: "在编辑器中打开",
        icon: <Pencil className="h-3.5 w-3.5" />,
        onSelect: () => onSelectDiscovered(item, true),
      },
      { type: "divider", id: "d1" },
      {
        type: "item",
        id: "copy-to-lib",
        label: "复制到我的曲库 (sheets)",
        icon: <FolderInput className="h-3.5 w-3.5" />,
        onSelect: () => onCopyDiscoveredToLibrary(item),
      },
    ];
  }, [
    contextTarget,
    managedSheets,
    inTauri,
    onSelectManaged,
    startInlineRename,
    handleDuplicate,
    handleMove,
    clearOriginalAudio,
    loadSheet,
    setActiveTab,
    onCopyBuiltinToLibrary,
    onSelectDiscovered,
    onCopyDiscoveredToLibrary,
  ]);

  const noSearchMatches =
    normQuery.length > 0 &&
    filteredManaged.length === 0 &&
    filteredBuiltins.length === 0 &&
    filteredDiscovered.length === 0;

  return (
    <aside
      tabIndex={-1}
      onKeyDown={handleSidebarKeyDown}
      className="flex w-[252px] shrink-0 flex-col border-r border-[var(--st-border-subtle)] bg-[var(--st-bg-panel)] select-none transition-colors duration-200 focus:outline-none"
    >
      {/* Optional Theme Header Ribbon Banner (Perform tab themed only) */}
      {showDecorations && theme.decorations.sidebarHeaderBanner && (
        <div className="flex items-center justify-between border-b border-[var(--st-border-divider)] bg-[var(--st-bg-surface)] px-3 py-1.5 text-[10.5px] font-medium text-[var(--st-accent-l1-text)]">
          <span className="inline-flex items-center gap-1.5">
            <RibbonMiniBow className="h-3 w-4 shrink-0" />
            <span>{theme.decorations.sidebarBannerText || `${theme.name} 曲库`}</span>
          </span>
          <span className="text-[var(--st-accent-tonic)]">✿</span>
        </div>
      )}

      {/* Search Header */}
      <div className="border-b border-[var(--st-border-divider)] p-2.5">
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--st-text-muted)]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && query) {
                e.stopPropagation();
                setQuery("");
              }
            }}
            placeholder="搜索曲库..."
            className="h-7 w-full rounded-md border border-[var(--st-border-subtle)] bg-[var(--st-bg-input)] pl-8 pr-7 text-[12px] text-[var(--st-text-primary)] placeholder-[var(--st-text-muted)] focus:border-[var(--st-accent-l1)] focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="absolute right-1.5 flex h-4 w-4 items-center justify-center rounded text-[var(--st-text-muted)] hover:text-[var(--st-text-primary)] cursor-pointer"
              title="清除搜索"
              aria-label="清除搜索"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Track Lists */}
      <div
        className="flex-1 overflow-y-auto px-2 py-2.5 space-y-4"
        onScroll={() => {
          if (contextTarget) setContextTarget(null);
        }}
      >
        {/* Section 1: Managed `sheets/` Library */}
        <div>
          <div className="mb-1.5 flex items-center justify-between px-1.5">
            <button
              type="button"
              onClick={() => setManagedExpanded((v) => !v)}
              className="flex items-center gap-1 text-[10.5px] font-semibold tracking-wider text-[var(--st-text-secondary)] hover:text-[var(--st-text-primary)] cursor-pointer"
            >
              {managedExpanded ? (
                <ChevronDown className="h-3 w-3 text-[var(--st-text-muted)]" />
              ) : (
                <ChevronRight className="h-3 w-3 text-[var(--st-text-muted)]" />
              )}
              <span>我的曲库</span>
              <span className="ml-0.5 rounded bg-[var(--st-bg-elevated)] px-1.5 py-[1px] font-mono text-[9.5px] font-normal tabular-nums text-[var(--st-text-muted)]">
                {filteredManaged.length}
              </span>
            </button>

            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => void handleRefreshLibrary()}
                className="flex h-5 w-5 items-center justify-center rounded text-[var(--st-text-muted)] hover:bg-[var(--st-bg-hover)] hover:text-[var(--st-text-primary)] transition-colors cursor-pointer"
                title="刷新 sheets 目录"
                aria-label="刷新 sheets 目录"
              >
                <RefreshCw className={`h-3 w-3 ${refreshing ? "animate-spin" : ""}`} />
              </button>
              {inTauri && (
                <button
                  type="button"
                  onClick={() => void handleOpenFolder()}
                  className="flex h-5 w-5 items-center justify-center rounded text-[var(--st-text-muted)] hover:bg-[var(--st-bg-hover)] hover:text-[var(--st-text-primary)] transition-colors cursor-pointer"
                  title={sheetsDir ? `打开目录：${sheetsDir}` : "打开 sheets 曲谱目录"}
                  aria-label="打开 sheets 曲谱目录"
                >
                  <FolderOutput className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>

          {managedExpanded && (
            <>
              {managedSheets.length === 0 && !normQuery ? (
                <div className="mx-1 rounded-lg border border-dashed border-[var(--st-border-strong)]/70 bg-[var(--st-bg-surface)]/45 px-3 py-3.5 text-center">
                  <Upload className="mx-auto mb-1.5 h-4 w-4 text-[var(--st-text-muted)]" />
                  <div className="text-[11px] font-medium text-[var(--st-text-body)]">
                    曲库为空
                  </div>
                  <p className="mt-1 text-[10px] leading-relaxed text-[var(--st-text-muted)]">
                    打开或拖入的琴谱将自动复制到{" "}
                    <span className="font-mono text-[var(--st-text-secondary)]">sheets</span>{" "}
                    目录，支持拖动调序与右键管理
                  </p>
                  <button
                    type="button"
                    onClick={onOpenSheet}
                    className="mt-2.5 inline-flex h-6 items-center gap-1 rounded-md border border-[var(--st-border-strong)] bg-[var(--st-bg-elevated)] px-2.5 text-[10.5px] font-medium text-[var(--st-text-primary)] hover:bg-[var(--st-bg-hover)] transition-colors cursor-pointer"
                  >
                    <FolderOpen className="h-3 w-3 text-[var(--st-accent-l1)]" />
                    <span>导入第一首谱子</span>
                  </button>
                </div>
              ) : (
                <div className="relative space-y-0.5">
                  {filteredManaged.map((item, idx) => {
                    const active = activeSheetId === item.id;
                    const isRenaming = renamingFileName === item.fileName;
                    const isBeingDragged = dragState?.fileName === item.fileName;
                    const showDropBefore =
                      dragState !== null &&
                      !normQuery &&
                      dragState.dropIndex === idx &&
                      dragState.fileName !== item.fileName;
                    const showDropAfterLast =
                      dragState !== null &&
                      !normQuery &&
                      idx === filteredManaged.length - 1 &&
                      dragState.dropIndex === filteredManaged.length &&
                      dragState.fileName !== item.fileName;
                    const keyLabel =
                      item.pitchLevel !== null && item.pitchLevel !== undefined
                        ? PITCH_LEVEL_NAMES[((item.pitchLevel % 12) + 12) % 12]
                        : null;

                    return (
                      <div
                        key={item.id}
                        ref={(el) => {
                          if (el) itemRowRefs.current.set(item.fileName, el);
                          else itemRowRefs.current.delete(item.fileName);
                        }}
                        onPointerDown={(e) => handleItemPointerDown(e, item)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setContextTarget({
                            kind: "managed",
                            item,
                            x: e.clientX,
                            y: e.clientY,
                          });
                        }}
                        className="relative"
                      >
                        {showDropBefore && (
                          <div className="pointer-events-none absolute -top-[2px] left-1.5 right-1.5 z-20 flex items-center">
                            <span className="h-1.5 w-1.5 rounded-full bg-[var(--st-accent-l1)]" />
                            <span className="h-[2px] flex-1 rounded-full bg-[var(--st-accent-l1)]" />
                          </div>
                        )}

                        <div
                          role="button"
                          tabIndex={0}
                          onClick={() => {
                            if (suppressClickRef.current || isRenaming) return;
                            onSelectManaged(item, false);
                          }}
                          onKeyDown={(e) => {
                            if (isRenaming) return;
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              onSelectManaged(item, false);
                            }
                          }}
                          className={`group relative flex w-full flex-col rounded-md pl-1.5 pr-1.5 py-1.5 text-left transition-colors ${
                            canReorder ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"
                          } ${
                            isBeingDragged
                              ? "opacity-35 ring-1 ring-dashed ring-[var(--st-accent-l1)]"
                              : active
                                ? "bg-[var(--st-bg-active)] text-[var(--st-text-primary)]"
                                : "text-[var(--st-text-secondary)] hover:bg-[var(--st-bg-hover)] hover:text-[var(--st-text-primary)]"
                          }`}
                        >
                          {/* Active Accent Bar */}
                          {active && !isBeingDragged && (
                            <span
                              className="absolute left-0 top-1.5 bottom-1.5 w-[2.5px] rounded-r bg-[var(--st-accent-l1)]"
                              aria-hidden="true"
                            />
                          )}

                          <div className="flex items-center justify-between gap-1">
                            <div className="flex min-w-0 flex-1 items-center gap-1">
                              {canReorder ? (
                                <GripVertical
                                  className="h-3 w-3 shrink-0 text-[var(--st-text-muted)] opacity-0 group-hover:opacity-75 transition-opacity"
                                  aria-hidden="true"
                                />
                              ) : (
                                <span className="w-1 shrink-0" />
                              )}

                              {active && useRibbonBadge && !isRenaming && (
                                <RibbonMiniBow className="h-2.5 w-3.5 shrink-0" />
                              )}

                              {isRenaming ? (
                                <input
                                  ref={renameInputRef}
                                  data-no-drag="true"
                                  type="text"
                                  value={renameDraft}
                                  onChange={(e) => setRenameDraft(e.target.value)}
                                  onClick={(e) => e.stopPropagation()}
                                  onKeyDown={(e) => {
                                    e.stopPropagation();
                                    if (e.key === "Enter") {
                                      e.preventDefault();
                                      void commitInlineRename();
                                    } else if (e.key === "Escape") {
                                      e.preventDefault();
                                      cancelInlineRename();
                                    }
                                  }}
                                  onBlur={() => void commitInlineRename()}
                                  className="h-5 min-w-0 flex-1 rounded border border-[var(--st-accent-l1)] bg-[var(--st-bg-input)] px-1.5 text-[11.5px] font-medium text-[var(--st-text-primary)] focus:outline-none"
                                />
                              ) : (
                                <span
                                  className={`truncate text-[12px] font-medium ${
                                    active
                                      ? "text-[var(--st-text-primary)]"
                                      : "text-[var(--st-text-body)]"
                                  }`}
                                  title={`${item.displayName} (${item.fileName})`}
                                >
                                  {item.displayName}
                                </span>
                              )}
                            </div>

                            {!isRenaming && (
                              <div className="flex shrink-0 items-center gap-1">
                                {item.pairedAudioPath && (
                                  <Music2
                                    className="h-3 w-3 text-[var(--st-status-ok)]"
                                    aria-label="已关联原曲音频"
                                  />
                                )}
                                {keyLabel && (
                                  <span
                                    className={`rounded px-1.5 py-[1px] text-[9.5px] font-medium tabular-nums ${
                                      active
                                        ? "bg-[var(--st-accent-l1-soft)] text-[var(--st-accent-l1-text)]"
                                        : "bg-[var(--st-bg-elevated)] text-[var(--st-text-secondary)]"
                                    }`}
                                  >
                                    {keyLabel}
                                  </span>
                                )}
                                <button
                                  type="button"
                                  data-no-drag="true"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    const rect = e.currentTarget.getBoundingClientRect();
                                    setContextTarget({
                                      kind: "managed",
                                      item,
                                      x: rect.left,
                                      y: rect.bottom + 4,
                                    });
                                  }}
                                  className="flex h-5 w-5 items-center justify-center rounded text-[var(--st-text-muted)] opacity-0 group-hover:opacity-100 hover:bg-[var(--st-bg-elevated)] hover:text-[var(--st-text-primary)] transition-opacity cursor-pointer"
                                  title="曲谱操作（重命名 / 排序 / 删除）"
                                  aria-label="曲谱更多操作"
                                >
                                  <MoreHorizontal className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            )}
                          </div>

                          <div className="mt-0.5 flex items-center gap-1.5 pl-4 text-[10px] text-[var(--st-text-muted)] tabular-nums">
                            <span className="rounded bg-[var(--st-bg-surface)] px-1 py-[0.5px] font-mono text-[9px] uppercase text-[var(--st-text-secondary)]">
                              {formatBadgeLabel(item.format)}
                            </span>
                            {item.bpm != null && <span>{item.bpm} BPM</span>}
                            {item.noteCount != null && (
                              <>
                                <span>·</span>
                                <span>{item.noteCount}音</span>
                              </>
                            )}
                          </div>
                        </div>

                        {showDropAfterLast && (
                          <div className="pointer-events-none absolute -bottom-[2px] left-1.5 right-1.5 z-20 flex items-center">
                            <span className="h-1.5 w-1.5 rounded-full bg-[var(--st-accent-l1)]" />
                            <span className="h-[2px] flex-1 rounded-full bg-[var(--st-accent-l1)]" />
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {canReorder && (
                    <div className="px-2 pt-1 text-[9.5px] text-[var(--st-text-muted)]/75">
                      拖动调整顺序 · 右键重命名或删除
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Section 2: Built-in Samples */}
        {filteredBuiltins.length > 0 && (
          <div>
            <button
              type="button"
              onClick={() => setBuiltinExpanded((v) => !v)}
              className="mb-1.5 flex w-full items-center justify-between px-1.5 text-left cursor-pointer"
            >
              <span className="flex items-center gap-1 text-[10.5px] font-semibold tracking-wider text-[var(--st-text-muted)] hover:text-[var(--st-text-secondary)]">
                {builtinExpanded ? (
                  <ChevronDown className="h-3 w-3" />
                ) : (
                  <ChevronRight className="h-3 w-3" />
                )}
                <span>内置曲目</span>
              </span>
              <span className="tabular-nums text-[10px] text-[var(--st-text-muted)]">
                {filteredBuiltins.length}
              </span>
            </button>

            {builtinExpanded && (
              <div className="space-y-0.5">
                {filteredBuiltins.map((item) => {
                  const active = activeSheetId === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        clearOriginalAudio();
                        loadSheet(item.load(), item.id);
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setContextTarget({
                          kind: "builtin",
                          item,
                          x: e.clientX,
                          y: e.clientY,
                        });
                      }}
                      className={`group relative flex w-full flex-col rounded-md px-2.5 py-2 text-left transition-colors cursor-pointer ${
                        active
                          ? "bg-[var(--st-bg-active)] text-[var(--st-text-primary)]"
                          : "text-[var(--st-text-secondary)] hover:bg-[var(--st-bg-hover)] hover:text-[var(--st-text-primary)]"
                      }`}
                    >
                      {active && (
                        <span
                          className="absolute left-0 top-1.5 bottom-1.5 w-[2.5px] rounded-r bg-[var(--st-accent-l1)]"
                          aria-hidden="true"
                        />
                      )}
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="flex min-w-0 items-center gap-1">
                          {active && useRibbonBadge && (
                            <RibbonMiniBow className="h-2.5 w-3.5 shrink-0" />
                          )}
                          <span
                            className={`truncate text-[12px] font-medium ${
                              active
                                ? "text-[var(--st-text-primary)]"
                                : "text-[var(--st-text-body)]"
                            }`}
                          >
                            {item.title}
                          </span>
                        </span>
                        <span
                          className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium tabular-nums ${
                            active
                              ? "bg-[var(--st-accent-l1-soft)] text-[var(--st-accent-l1-text)]"
                              : "bg-[var(--st-bg-elevated)] text-[var(--st-text-secondary)]"
                          }`}
                        >
                          {item.keyName}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-[var(--st-text-muted)]">
                        <span className="truncate">{item.subtitle}</span>
                        <span>·</span>
                        <span className="tabular-nums">{item.bpm} BPM</span>
                        <span>·</span>
                        <span className="tabular-nums">{item.noteCount}音</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Section 3: Auto-Discovered Repo Sheets (only when running inside sky-tune repo) */}
        {discoveredSheets.length > 0 && filteredDiscovered.length > 0 && (
          <div>
            <button
              type="button"
              onClick={() => setRepoExpanded((v) => !v)}
              className="mb-1.5 flex w-full items-center justify-between px-1.5 text-left cursor-pointer"
            >
              <span className="flex items-center gap-1 text-[10.5px] font-semibold tracking-wider text-[var(--st-text-muted)] hover:text-[var(--st-text-secondary)]">
                {repoExpanded ? (
                  <ChevronDown className="h-3 w-3" />
                ) : (
                  <ChevronRight className="h-3 w-3" />
                )}
                <span>项目目录</span>
              </span>
              <span className="tabular-nums text-[10px] text-[var(--st-text-muted)]">
                {filteredDiscovered.length}
              </span>
            </button>

            {repoExpanded && (
              <div className="space-y-0.5">
                {filteredDiscovered.map((item) => {
                  const active = activeSheetId === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onSelectDiscovered(item, false)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setContextTarget({
                          kind: "discovered",
                          item,
                          x: e.clientX,
                          y: e.clientY,
                        });
                      }}
                      className={`group relative flex w-full flex-col rounded-md px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
                        active
                          ? "bg-[var(--st-bg-active)] text-[var(--st-text-primary)]"
                          : "text-[var(--st-text-secondary)] hover:bg-[var(--st-bg-hover)] hover:text-[var(--st-text-primary)]"
                      }`}
                    >
                      {active && (
                        <span
                          className="absolute left-0 top-1.5 bottom-1.5 w-[2.5px] rounded-r bg-[var(--st-accent-l1)]"
                          aria-hidden="true"
                        />
                      )}
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="flex min-w-0 items-center gap-1">
                          {active && useRibbonBadge && (
                            <RibbonMiniBow className="h-2.5 w-3.5 shrink-0" />
                          )}
                          <span className="truncate text-[12px] font-medium">{item.name}</span>
                        </span>
                        {item.pairedAudioPath && (
                          <Music2
                            className="h-3 w-3 shrink-0 text-[var(--st-status-ok)]"
                            aria-label="已关联原曲音频"
                          />
                        )}
                      </div>
                      <div className="mt-0.5 text-[10px] text-[var(--st-text-muted)]">
                        {item.category}
                        {item.pairedAudioPath ? " · 含原曲对照" : ""}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {noSearchMatches && (
          <div className="px-3 py-6 text-center text-[11px] text-[var(--st-text-muted)]">
            未找到匹配「{query}」的曲目
          </div>
        )}
      </div>

      {/* Sidebar Footer Actions */}
      <div className="grid grid-cols-2 gap-1.5 border-t border-[var(--st-border-divider)] p-2">
        <button
          type="button"
          onClick={onOpenSheet}
          className="inline-flex h-7 items-center justify-center gap-1 rounded-md border border-[var(--st-border-subtle)] bg-[var(--st-bg-elevated)] text-[11px] font-medium text-[var(--st-text-body)] hover:bg-[var(--st-bg-hover)] hover:text-[var(--st-text-primary)] transition-colors cursor-pointer"
          title="打开琴谱并自动复制到 sheets 目录 (Ctrl+O)"
        >
          <FolderOpen className="h-3.5 w-3.5 text-[var(--st-text-secondary)]" />
          <span>打开谱子</span>
        </button>
        <button
          type="button"
          onClick={createNewSheet}
          className="inline-flex h-7 items-center justify-center gap-1 rounded-md border border-[var(--st-border-subtle)] bg-[var(--st-bg-elevated)] text-[11px] font-medium text-[var(--st-text-body)] hover:bg-[var(--st-bg-hover)] hover:text-[var(--st-text-primary)] transition-colors cursor-pointer"
          title="创建空白琴谱并进入编辑器"
        >
          <FilePlus2 className="h-3.5 w-3.5 text-[var(--st-text-secondary)]" />
          <span>新建谱子</span>
        </button>
      </div>

      {/* Floating Drag Ghost Pill */}
      {dragState && (
        <div
          style={{ left: dragState.clientX + 12, top: dragState.clientY - 12 }}
          className="pointer-events-none fixed z-50 flex max-w-[200px] items-center gap-1.5 rounded-md border border-[var(--st-accent-l1)] bg-[var(--st-bg-elevated)]/95 px-2.5 py-1 text-[11.5px] font-medium text-[var(--st-text-primary)] shadow-xl"
        >
          <GripVertical className="h-3 w-3 shrink-0 text-[var(--st-accent-l1)]" />
          <span className="truncate">{dragState.displayName}</span>
        </div>
      )}

      {/* Right-Click Context Menu */}
      {contextTarget && (
        <SheetContextMenu
          x={contextTarget.x}
          y={contextTarget.y}
          entries={contextEntries}
          onClose={() => setContextTarget(null)}
        />
      )}

      {/* Delete Confirmation Dialog */}
      {confirmDelete && (
        <ConfirmDeleteSheetDialog
          displayName={confirmDelete.displayName}
          fileName={confirmDelete.fileName}
          onCancel={() => setConfirmDelete(null)}
          onConfirm={() => void handleConfirmDelete()}
        />
      )}
    </aside>
  );
};
