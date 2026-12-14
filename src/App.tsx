import React, { useCallback, useEffect, useState } from "react";
import { Upload } from "lucide-react";
import { skyAudioEngine } from "@/audio/audioEngine";
import {
  DiscoveredSheetItem,
  getPrivilegeStatus,
  isTauriRuntime,
  listPcWindows,
  listProjectSheets,
  pickAudioFile,
  pickSheetFile,
  readLocalAudioBuffer,
  readLocalSheetText,
  saveSheetFile,
  subscribeAutoPlayEvents,
} from "@/bridge/platform";
import { EditWorkspace } from "@/components/EditWorkspace";
import { LibrarySidebar } from "@/components/LibrarySidebar";
import { PerformWorkspace } from "@/components/PerformWorkspace";
import { PlayerDock } from "@/components/PlayerDock";
import { TopBar } from "@/components/TopBar";
import { WindowTitleBar } from "@/components/WindowTitleBar";
import {
  decodeSheetBytes,
  parseSkyStudioText,
  serializeSkytune,
  serializeSkyStudioJson,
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
  const setDiscoveredSheets = useStudioStore((s) => s.setDiscoveredSheets);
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

  // Discover local sheets + installed theme packs + Sky PC window + privilege status on launch
  useEffect(() => {
    void (async () => {
      const [items] = await Promise.all([
        listProjectSheets(),
        hydrateInstalledThemes(),
        handleRefreshWindows(),
      ]);
      setDiscoveredSheets(items);
    })();
  }, [setDiscoveredSheets, hydrateInstalledThemes, handleRefreshWindows]);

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

  // Context-aware global keyboard shortcuts (Perform live play vs Edit navigation)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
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
  }, [togglePlay, seek, pcKeyLayout]);

  const handleOpenSheet = useCallback(async () => {
    try {
      const res = await pickSheetFile();
      if (!res) return;
      const doc = parseSkyStudioText(res.text, res.name.replace(/\.[^.]+$/, ""), res.path);
      loadSheet(doc, res.path ?? res.name);
      flashToast(`已加载琴谱：${doc.name}（${doc.notes.length} 音符）`);
    } catch (err) {
      flashToast(`琴谱解析失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }, [loadSheet, flashToast]);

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

  const handleSelectDiscovered = useCallback(
    async (item: DiscoveredSheetItem) => {
      try {
        const text = await readLocalSheetText(item.sheetPath);
        const doc = parseSkyStudioText(text, item.name, item.sheetPath);
        loadSheet(doc, item.id);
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
    [loadSheet, loadOriginalAudioBuffer, clearOriginalAudio, flashToast]
  );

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
        const label = format === "skytune" ? ".skytune" : format.toUpperCase();
        flashToast(`已保存 ${label}：${res.fileName}`);
      } catch (err) {
        flashToast(`导出失败：${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [markSaved, flashToast]
  );

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const files = Array.from(e.dataTransfer.files || []);
    if (files.length === 0) return;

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
          const text = decodeSheetBytes(new Uint8Array(buf));
          if (lower.endsWith(".json") && isThemePackJsonText(text)) {
            const pack = await importThemePackFromJson(text, f.name.replace(/\.json$/i, ""));
            flashToast(`已导入并应用主题包：${pack.name}`);
          } else {
            const doc = parseSkyStudioText(text, f.name.replace(/\.[^.]+$/, ""), f.name);
            loadSheet(doc, f.name);
            flashToast(`已加载琴谱：${doc.name}（${doc.notes.length} 音符）`);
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
      onDragOver={(e) => {
        e.preventDefault();
        if (!isDragging) setIsDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDragging(false);
      }}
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
            onSelectDiscovered={(item) => void handleSelectDiscovered(item)}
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
            松开即可导入琴谱、原曲音频或主题包
          </div>
          <div className="mt-1 text-[11px] text-[var(--st-text-secondary)]">
            支持 .skytune、Sky Studio .json / UTF-16 .txt、MP3 / WAV / FLAC 与 .skytune-theme.json
          </div>
        </div>
      )}
    </div>
  );
};
