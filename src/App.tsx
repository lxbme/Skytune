import React, { useCallback, useEffect, useRef, useState } from "react";
import { Upload } from "lucide-react";
import { skyAudioEngine } from "@/audio/audioEngine";
import {
  DiscoveredSheetItem,
  getPrivilegeStatus,
  importSheetBytesToLibrary,
  importSheetFileToLibrary,
  isTauriRuntime,
  listPcWindows,
  listProjectSheets,
  ManagedSheetItem,
  pickAudioFile,
  pickSheetFiles,
  readLocalAudioBuffer,
  readLocalSheetText,
  readManagedSheetText,
  saveManagedSheetContent,
  saveSheetFile,
  subscribeAutoPlayEvents,
} from "@/bridge/platform";
import { EditWorkspace } from "@/components/EditWorkspace";
import { LibrarySidebar } from "@/components/LibrarySidebar";
import { PerformWorkspace } from "@/components/PerformWorkspace";
import { PlayerDock } from "@/components/PlayerDock";
import { TopBar } from "@/components/TopBar";
import { WindowTitleBar } from "@/components/WindowTitleBar";
import { BuiltInSampleMeta } from "@/core/sampleSheets";
import {
  decodeSheetBytes,
  parseSkyStudioText,
  serializeSkytune,
  serializeSkyStudioJson,
  SheetDocument,
} from "@/core/sheetParser";
import { pcKeyEventToSkyIndex } from "@/core/skyTheory";
import { useStudioStore } from "@/store/studioStore";
import { isThemePackJsonText, themeVarsToStyle } from "@/themes";
import { useEffectiveTheme } from "@/themes/useEffectiveTheme";

export const App: React.FC = () => {
  const activeTab = useStudioStore((s) => s.activeTab);
  const libraryOpen = useStudioStore((s) => s.libraryOpen);
  const pcKeyLayout = useStudioStore((s) => s.pcKeyLayout);
  const statusToast = useStudioStore((s) => s.statusToast);

  const loadSheet = useStudioStore((s) => s.loadSheet);
  const setActiveTab = useStudioStore((s) => s.setActiveTab);
  const setDiscoveredSheets = useStudioStore((s) => s.setDiscoveredSheets);
  const hydrateManagedSheets = useStudioStore((s) => s.hydrateManagedSheets);
  const setPcWindows = useStudioStore((s) => s.setPcWindows);
  const setTargetHwnd = useStudioStore((s) => s.setTargetHwnd);
  const setSelfElevated = useStudioStore((s) => s.setSelfElevated);
  const setAutoPlayState = useStudioStore((s) => s.setAutoPlayState);
  const setDisplayTimeMs = useStudioStore((s) => s.setDisplayTimeMs);
  const flashKey = useStudioStore((s) => s.flashKey);
  const loadOriginalAudioBuffer = useStudioStore((s) => s.loadOriginalAudioBuffer);
  const clearOriginalAudio = useStudioStore((s) => s.clearOriginalAudio);
  const markSaved = useStudioStore((s) => s.markSaved);
  const togglePlay = useStudioStore((s) => s.togglePlay);
  const seek = useStudioStore((s) => s.seek);
  const setToast = useStudioStore((s) => s.setToast);
  const hydrateInstalledThemes = useStudioStore((s) => s.hydrateInstalledThemes);
  const importThemePackFromJson = useStudioStore((s) => s.importThemePackFromJson);

  const [isDragging, setIsDragging] = useState(false);
  const [refreshingWindows, setRefreshingWindows] = useState(false);
  const [windowMaximized, setWindowMaximized] = useState(false);
  const dragDepthRef = useRef(0);
  const lastFocusSyncRef = useRef(0);

  const inTauri = isTauriRuntime();
  const { theme } = useEffectiveTheme();

  const flashToast = useCallback(
    (msg: string) => {
      setToast(msg);
    },
    [setToast]
  );

  const handleRefreshWindows = useCallback(async () => {
    setRefreshingWindows(true);
    try {
      const [wins, priv] = await Promise.all([listPcWindows(), getPrivilegeStatus()]);
      setPcWindows(wins);
      setSelfElevated(priv.selfElevated);
      const curTarget = useStudioStore.getState().targetHwnd;
      const skyWin = wins.find((w) => w.isSkyCandidate);
      if (skyWin && (curTarget === null || !wins.some((w) => w.hwnd === curTarget))) {
        setTargetHwnd(skyWin.hwnd);
      }
    } finally {
      setRefreshingWindows(false);
    }
  }, [setPcWindows, setSelfElevated, setTargetHwnd]);

  // Discover `sheets/` library + local repo sheets + installed themes + Sky PC window on launch
  useEffect(() => {
    void (async () => {
      const [, items] = await Promise.all([
        hydrateManagedSheets(),
        listProjectSheets(),
        hydrateInstalledThemes(),
        handleRefreshWindows(),
      ]);
      setDiscoveredSheets(items);
    })();
  }, [hydrateManagedSheets, setDiscoveredSheets, hydrateInstalledThemes, handleRefreshWindows]);

  // Silently re-sync `sheets/` folder when returning focus to the app (picks up Explorer edits)
  useEffect(() => {
    const onFocus = () => {
      const now = Date.now();
      if (now - lastFocusSyncRef.current < 2000) return;
      lastFocusSyncRef.current = now;
      void hydrateManagedSheets();
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [hydrateManagedSheets]);

  // Subscribe to live Rust Auto-Play events so playhead & 3x5 keyboard stay in sync with Sky
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    void subscribeAutoPlayEvents(
      (payload) => {
        setAutoPlayState(payload);
        if (payload.status === "playing" || payload.status === "paused") {
          skyAudioEngine.seek(payload.currentTimeMs);
          setDisplayTimeMs(payload.currentTimeMs);
        }
        if (
          payload.message &&
          (payload.status === "stopped" ||
            payload.status === "finished" ||
            payload.status === "error" ||
            payload.status === "paused")
        ) {
          flashToast(payload.message);
        }
      },
      (evt) => {
        const layer = evt.layer === 2 ? 2 : evt.layer === 3 ? 3 : 1;
        flashKey(evt.keyIdx, layer);
      }
    ).then((fn) => {
      unlisten = fn;
    });
    return () => {
      if (unlisten) unlisten();
    };
  }, [setAutoPlayState, setDisplayTimeMs, flashKey, flashToast]);

  const loadManagedItemIntoWorkspace = useCallback(
    async (item: ManagedSheetItem, openInEdit = false, preloadedDoc?: SheetDocument) => {
      const doc =
        preloadedDoc ??
        parseSkyStudioText(
          await readManagedSheetText(item),
          item.displayName,
          item.sheetPath
        );
      const normalizedDoc: SheetDocument = {
        ...doc,
        name: item.displayName || doc.name,
        sourcePath: item.sheetPath,
      };
      loadSheet(normalizedDoc, item.id);
      if (openInEdit) {
        setActiveTab("edit");
      }

      if (item.pairedAudioPath && isTauriRuntime()) {
        try {
          const audioBuf = await readLocalAudioBuffer(item.pairedAudioPath);
          const audioName = item.pairedAudioPath.split(/[\\/]/).pop() || "original.mp3";
          await loadOriginalAudioBuffer(audioName, audioBuf);
          return { doc: normalizedDoc, audioName };
        } catch {
          clearOriginalAudio();
        }
      } else {
        clearOriginalAudio();
      }
      return { doc: normalizedDoc, audioName: null };
    },
    [loadSheet, setActiveTab, loadOriginalAudioBuffer, clearOriginalAudio]
  );

  const handleOpenSheet = useCallback(async () => {
    try {
      const pickedList = await pickSheetFiles();
      if (pickedList.length === 0) return;

      const imported: Array<{ item: ManagedSheetItem; doc: SheetDocument; copied: boolean }> = [];
      let failedCount = 0;
      let lastError = "";

      for (const picked of pickedList) {
        try {
          if (picked.path && isTauriRuntime()) {
            // Validate sheet parses cleanly before copying into `sheets/`
            const text = await readLocalSheetText(picked.path);
            const parsedDoc = parseSkyStudioText(
              text,
              picked.name.replace(/\.[^.]+$/, ""),
              picked.path
            );
            const res = await importSheetFileToLibrary(picked.path);
            imported.push({
              item: res.item,
              doc: { ...parsedDoc, name: res.item.displayName, sourcePath: res.item.sheetPath },
              copied: res.copied,
            });
          } else {
            const bytes =
              picked.bytes ?? new TextEncoder().encode(picked.text ?? "");
            const text = picked.text ?? decodeSheetBytes(bytes);
            const parsedDoc = parseSkyStudioText(
              text,
              picked.name.replace(/\.[^.]+$/, ""),
              picked.name
            );
            const res = await importSheetBytesToLibrary(picked.name, bytes, text);
            imported.push({
              item: res.item,
              doc: { ...parsedDoc, name: res.item.displayName, sourcePath: res.item.sheetPath },
              copied: res.copied,
            });
          }
        } catch (err) {
          failedCount += 1;
          lastError = err instanceof Error ? err.message : String(err);
        }
      }

      if (imported.length === 0) {
        flashToast(`琴谱解析失败：${lastError || "无效文件"}`);
        return;
      }

      await hydrateManagedSheets();
      const primary = imported[0];
      const { doc, audioName } = await loadManagedItemIntoWorkspace(
        primary.item,
        false,
        primary.doc
      );

      if (imported.length === 1) {
        const copiedTag = primary.copied ? "已复制到 sheets 目录" : "已加载曲库琴谱";
        const audioHint = audioName ? ` · 含原曲 ${audioName}` : "";
        flashToast(`${copiedTag}：${doc.name}（${doc.notes.length} 音符${audioHint}）`);
      } else {
        const copiedCount = imported.filter((i) => i.copied).length;
        const failHint = failedCount > 0 ? `，${failedCount} 个失败` : "";
        flashToast(
          `已导入 ${imported.length} 首琴谱（新增 ${copiedCount} 首至 sheets${failHint}），当前：${doc.name}`
        );
      }
    } catch (err) {
      flashToast(`打开琴谱失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }, [hydrateManagedSheets, loadManagedItemIntoWorkspace, flashToast]);

  // Context-aware global keyboard shortcuts (Ctrl+O, Space, Perform live play vs Edit navigation)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "o") {
        e.preventDefault();
        void handleOpenSheet();
        return;
      }

      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      if (e.code === "Space") {
        e.preventDefault();
        togglePlay();
        return;
      }

      const state = useStudioStore.getState();

      // In Edit mode, arrow keys nudge selected notes if any are selected; otherwise seek timeline
      const hasEditSelection = state.activeTab === "edit" && state.selectedNoteIds.length > 0;
      if (!hasEditSelection && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.code === "ArrowLeft") {
          e.preventDefault();
          seek(skyAudioEngine.getCurrentTimeMs() - 2000);
          return;
        }
        if (e.code === "ArrowRight") {
          e.preventDefault();
          seek(skyAudioEngine.getCurrentTimeMs() + 2000);
          return;
        }
      }

      // Live PC keyboard play only in Perform tab so Edit tool shortcuts (V/B/E) never conflict
      if (state.activeTab === "perform" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat) {
        const idx = pcKeyEventToSkyIndex(e.key, pcKeyLayout);
        if (idx !== -1) {
          skyAudioEngine.triggerKeyNow(idx, 1);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleOpenSheet, togglePlay, seek, pcKeyLayout]);

  const handleOpenAudio = useCallback(async () => {
    try {
      const res = await pickAudioFile();
      if (!res) return;
      await loadOriginalAudioBuffer(res.name, res.buffer);
      flashToast(`已加载原曲对照：${res.name}`);
    } catch (err) {
      flashToast(`音频解码失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }, [loadOriginalAudioBuffer, flashToast]);

  const handleSelectManaged = useCallback(
    async (item: ManagedSheetItem, openInEdit = false) => {
      try {
        const { doc, audioName } = await loadManagedItemIntoWorkspace(item, openInEdit);
        if (audioName) {
          flashToast(`已加载：${doc.name}（已关联原曲 ${audioName}）`);
        } else {
          flashToast(`已加载：${doc.name}（${doc.notes.length} 音符）`);
        }
      } catch (err) {
        flashToast(`读取曲库琴谱失败：${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [loadManagedItemIntoWorkspace, flashToast]
  );

  const handleSelectDiscovered = useCallback(
    async (item: DiscoveredSheetItem, openInEdit = false) => {
      try {
        const text = await readLocalSheetText(item.sheetPath);
        const doc = parseSkyStudioText(text, item.name, item.sheetPath);
        loadSheet(doc, item.id);
        if (openInEdit) {
          setActiveTab("edit");
        }
        if (item.pairedAudioPath) {
          try {
            const audioBuf = await readLocalAudioBuffer(item.pairedAudioPath);
            const audioName = item.pairedAudioPath.split(/[\\/]/).pop() || "original.mp3";
            await loadOriginalAudioBuffer(audioName, audioBuf);
            flashToast(`已加载：${doc.name}（已关联原曲 ${audioName}）`);
            return;
          } catch {
            clearOriginalAudio();
          }
        } else {
          clearOriginalAudio();
        }
        flashToast(`已加载：${doc.name}（${doc.notes.length} 音符）`);
      } catch (err) {
        flashToast(`读取本地琴谱失败：${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [loadSheet, setActiveTab, loadOriginalAudioBuffer, clearOriginalAudio, flashToast]
  );

  const handleCopyBuiltinToLibrary = useCallback(
    async (item: BuiltInSampleMeta) => {
      try {
        const doc = item.load();
        const serialized = serializeSkytune(doc);
        const bytes = new TextEncoder().encode(serialized);
        const res = await importSheetBytesToLibrary(`${doc.name}.skytune`, bytes, serialized);
        await hydrateManagedSheets();
        await loadManagedItemIntoWorkspace(res.item, false);
        flashToast(
          res.copied
            ? `已复制到 sheets 曲库：${res.item.displayName}`
            : `曲库中已存在相同琴谱：${res.item.displayName}`
        );
      } catch (err) {
        flashToast(`复制到曲库失败：${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [hydrateManagedSheets, loadManagedItemIntoWorkspace, flashToast]
  );

  const handleCopyDiscoveredToLibrary = useCallback(
    async (item: DiscoveredSheetItem) => {
      try {
        const res = await importSheetFileToLibrary(item.sheetPath);
        await hydrateManagedSheets();
        await loadManagedItemIntoWorkspace(res.item, false);
        flashToast(
          res.copied
            ? `已复制到 sheets 曲库：${res.item.displayName}`
            : `曲库中已存在相同琴谱：${res.item.displayName}`
        );
      } catch (err) {
        flashToast(`复制到曲库失败：${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [hydrateManagedSheets, loadManagedItemIntoWorkspace, flashToast]
  );

  const handleSaveToLibrary = useCallback(async () => {
    try {
      const { sheet, pitchLevel, activeSheetId, managedSheets } = useStudioStore.getState();
      const existing = activeSheetId.startsWith("sheet:")
        ? managedSheets.find((m) => m.id === activeSheetId)
        : undefined;

      if (existing) {
        const fmt = existing.format.toLowerCase();
        const isSkytune = fmt === "skytune";
        const isUtf16Txt = fmt === "txt";
        const content = isSkytune
          ? serializeSkytune(sheet, { pitchLevelOverride: pitchLevel })
          : serializeSkyStudioJson(sheet, pitchLevel);
        const updated = await saveManagedSheetContent(existing.fileName, content, isUtf16Txt);
        await hydrateManagedSheets();
        markSaved(updated.sheetPath);
        flashToast(`已保存更改至 sheets 曲库：${updated.displayName}`);
        return;
      }

      // Save brand-new or non-library sheet directly into `sheets/` as `.skytune`
      const serialized = serializeSkytune(sheet, { pitchLevelOverride: pitchLevel });
      const safeStem = sheet.name.replace(/[<>:"/\\|?*]+/g, "_").trim() || "untitled";
      const bytes = new TextEncoder().encode(serialized);
      const res = await importSheetBytesToLibrary(`${safeStem}.skytune`, bytes, serialized);
      await hydrateManagedSheets();
      useStudioStore.setState((s) => ({
        activeSheetId: res.item.id,
        isDirty: false,
        sheet: { ...s.sheet, sourcePath: res.item.sheetPath },
      }));
      flashToast(`已保存至 sheets 曲库：${res.item.displayName}`);
    } catch (err) {
      flashToast(`保存失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }, [hydrateManagedSheets, markSaved, flashToast]);

  const handleExportSheet = useCallback(
    async (format: "skytune" | "json" | "txt") => {
      try {
        const { sheet, pitchLevel } = useStudioStore.getState();
        const serialized =
          format === "skytune"
            ? serializeSkytune(sheet, { pitchLevelOverride: pitchLevel })
            : serializeSkyStudioJson(sheet, pitchLevel);
        const res = await saveSheetFile(sheet.name, serialized, format);
        if (!res) return;
        markSaved(res.savedPath);
        await hydrateManagedSheets();
        const label = format === "skytune" ? ".skytune" : format.toUpperCase();
        flashToast(`已导出 ${label}：${res.fileName}`);
      } catch (err) {
        flashToast(`导出失败：${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [markSaved, hydrateManagedSheets, flashToast]
  );

  const isFileDrag = (e: React.DragEvent) =>
    Array.from(e.dataTransfer?.types ?? []).includes("Files");

  const handleDragEnter = (e: React.DragEvent) => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setIsDragging(true);
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (!isFileDrag(e)) return;
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragging(false);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    dragDepthRef.current = 0;
    setIsDragging(false);

    const files = Array.from(e.dataTransfer.files || []);
    if (files.length === 0) return;

    const importedSheets: Array<{ item: ManagedSheetItem; doc: SheetDocument; copied: boolean }> =
      [];

    for (const f of files) {
      const lower = f.name.toLowerCase();
      try {
        if (lower.endsWith(".skytune-theme.json")) {
          const text = await f.text();
          const pack = await importThemePackFromJson(
            text,
            f.name.replace(/\.skytune-theme\.json$/i, "")
          );
          flashToast(`已导入并应用主题包：${pack.name}`);
        } else if (
          lower.endsWith(".skytune") ||
          lower.endsWith(".json") ||
          lower.endsWith(".txt") ||
          lower.endsWith(".skysheet")
        ) {
          const buf = await f.arrayBuffer();
          const bytes = new Uint8Array(buf);
          const text = decodeSheetBytes(bytes);
          if (lower.endsWith(".json") && isThemePackJsonText(text)) {
            const pack = await importThemePackFromJson(text, f.name.replace(/\.json$/i, ""));
            flashToast(`已导入并应用主题包：${pack.name}`);
          } else {
            const parsedDoc = parseSkyStudioText(text, f.name.replace(/\.[^.]+$/, ""), f.name);
            const res = await importSheetBytesToLibrary(f.name, bytes, text);
            importedSheets.push({
              item: res.item,
              doc: { ...parsedDoc, name: res.item.displayName, sourcePath: res.item.sheetPath },
              copied: res.copied,
            });
          }
        } else if (/\.(mp3|wav|flac|ogg|m4a|webm)$/i.test(lower)) {
          const buf = await f.arrayBuffer();
          await loadOriginalAudioBuffer(f.name, buf);
          flashToast(`已加载原曲对照：${f.name}`);
        }
      } catch (err) {
        flashToast(`处理文件 ${f.name} 失败：${err instanceof Error ? err.message : String(err)}`);
      }
    }

    if (importedSheets.length > 0) {
      await hydrateManagedSheets();
      const first = importedSheets[0];
      const { doc } = await loadManagedItemIntoWorkspace(first.item, false, first.doc);
      if (importedSheets.length === 1) {
        flashToast(
          first.copied
            ? `已导入并复制到 sheets 目录：${doc.name}（${doc.notes.length} 音符）`
            : `已加载曲库琴谱：${doc.name}（${doc.notes.length} 音符）`
        );
      } else {
        flashToast(`已导入 ${importedSheets.length} 首琴谱至 sheets 目录，当前：${doc.name}`);
      }
    }
  };

  return (
    <div
      data-studio-theme={theme.id}
      data-studio-color-scheme={theme.colorScheme}
      style={{
        ...themeVarsToStyle(theme),
        borderColor: inTauri && !windowMaximized ? theme.titlebar.windowFrameBorder : undefined,
      }}
      className={`relative flex h-screen w-screen flex-col overflow-hidden bg-[var(--st-bg-base)] text-[var(--st-text-primary)] ${
        inTauri && !windowMaximized ? "border" : ""
      }`}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Internal Tauri Custom Titlebar (replaces native Windows titlebar & follows active theme) */}
      {inTauri && <WindowTitleBar onMaximizedChange={setWindowMaximized} />}

      {/* Top Studio Bar with Perform / Edit Workspace Tabs */}
      <TopBar onOpenSheet={() => void handleOpenSheet()} />

      {/* Main Content Area: Collapsible Library Sidebar + Active Tab Workspace */}
      <div className="relative z-0 flex min-h-0 flex-1 overflow-hidden">
        {libraryOpen && (
          <LibrarySidebar
            onOpenSheet={() => void handleOpenSheet()}
            onSelectManaged={(item, openInEdit) => void handleSelectManaged(item, openInEdit)}
            onSelectDiscovered={(item, openInEdit) => void handleSelectDiscovered(item, openInEdit)}
            onCopyBuiltinToLibrary={(item) => void handleCopyBuiltinToLibrary(item)}
            onCopyDiscoveredToLibrary={(item) => void handleCopyDiscoveredToLibrary(item)}
          />
        )}

        <main className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
          {activeTab === "perform" ? (
            <PerformWorkspace
              onRefreshWindows={handleRefreshWindows}
              refreshingWindows={refreshingWindows}
            />
          ) : (
            <EditWorkspace
              onSaveToLibrary={() => void handleSaveToLibrary()}
              onSaveSkytune={() => void handleExportSheet("skytune")}
              onExportJson={() => void handleExportSheet("json")}
              onExportTxt={() => void handleExportSheet("txt")}
            />
          )}
        </main>
      </div>

      {/* Unified Bottom Player & Audio Deck */}
      <PlayerDock onPickAudio={() => void handleOpenAudio()} />

      {/* Theme-aware Toast Notification */}
      {statusToast && (
        <div className="pointer-events-none fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-md border border-[var(--st-border-strong)] bg-[var(--st-bg-elevated)] px-3.5 py-1.5 text-[12px] text-[var(--st-text-primary)] shadow-lg">
          {statusToast}
        </div>
      )}

      {/* Drag-and-Drop Overlay */}
      {isDragging && (
        <div className="pointer-events-none fixed inset-3 z-50 flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--st-accent-l1)] bg-[var(--st-bg-base)]/92">
          <Upload className="mb-2 h-8 w-8 text-[var(--st-accent-l1)]" />
          <div className="text-[14px] font-medium text-[var(--st-text-primary)]">
            松开即可导入琴谱（自动保存至 sheets 曲库）、原曲音频或主题包
          </div>
          <div className="mt-1 text-[11px] text-[var(--st-text-secondary)]">
            支持批量拖入 .skytune、Sky Studio .json / UTF-16 .txt、MP3 / WAV / FLAC 与 .skytune-theme.json
          </div>
        </div>
      )}
    </div>
  );
};
