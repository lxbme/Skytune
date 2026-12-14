/**
 * Central Zustand store for Sky-Tune Studio.
 * Separates Perform workspace state and Edit workspace state (with Undo/Redo history & direct note editing).
 */

import { create } from "zustand";
import { skyAudioEngine } from "@/audio/audioEngine";
import { getCanonFingerstyleSheet } from "@/core/sampleSheets";
import {
  computeSheetDurationMs,
  createEmptySheet,
  parseSkyStudioText,
  SheetDocument,
  SheetNote,
} from "@/core/sheetParser";
import { NotationMode, PcKeyLayout, PianoVoicing } from "@/core/skyTheory";
import { parseThemePackJson, ThemePack, ThemePackId } from "@/themes";
import {
  AutoPlayStatePayload,
  autoplaySetSpeed,
  deleteInstalledThemeRaw,
  deleteManagedSheet as deleteManagedSheetBridge,
  DiscoveredSheetItem,
  DispatchMode,
  duplicateManagedSheet as duplicateManagedSheetBridge,
  getSheetsDir,
  listInstalledThemesRaw,
  listManagedSheets,
  ManagedSheetItem,
  PcWindowInfo,
  readManagedSheetText,
  renameManagedSheet as renameManagedSheetBridge,
  reorderManagedSheets as reorderManagedSheetsBridge,
  saveInstalledThemeRaw,
  TestKeyResult,
} from "@/bridge/platform";

export type WorkspaceTab = "perform" | "edit";
export type AudioMixPreset = "both" | "sky" | "orig";
export type EditorTool = "select" | "draw" | "erase";
/** Snap divisions per quarter-note beat: 1 = 1/4, 2 = 1/8, 4 = 1/16, 8 = 1/32, 0 = Free */
export type EditorSnapDiv = 0 | 1 | 2 | 4 | 8;

export interface ActiveKeyFlash {
  layer: 1 | 2 | 3;
  triggeredAt: number;
}

export interface NoteMoveUpdate {
  id: string;
  time: number;
  keyIdx: number;
}

const MAX_UNDO_HISTORY = 60;
const STORAGE_THEME_ID = "skytune.performThemeId";
const STORAGE_SHOW_TACHIE = "skytune.themeShowTachie";
const STORAGE_SHOW_DECORATIONS = "skytune.themeShowDecorations";
const STORAGE_TACHIE_OPACITY = "skytune.themeTachieOpacity";

function readStorage(key: string): string | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore private-mode / quota errors
  }
}

function loadInitialThemeId(): ThemePackId {
  const saved = readStorage(STORAGE_THEME_ID);
  return saved && saved.trim().length > 0 ? saved.trim() : "default";
}

function loadInitialBool(key: string, fallback: boolean): boolean {
  const saved = readStorage(key);
  if (saved === "true") return true;
  if (saved === "false") return false;
  return fallback;
}

function loadInitialOpacity(): number {
  const saved = readStorage(STORAGE_TACHIE_OPACITY);
  if (!saved) return 0.92;
  const parsed = Number(saved);
  if (!Number.isFinite(parsed)) return 0.92;
  return Math.max(0.2, Math.min(1, parsed));
}

let noteIdSeq = 1;
let toastDismissTimer: ReturnType<typeof setTimeout> | null = null;
const DEFAULT_TOAST_DURATION_MS = 2800;

function nextNoteId(): string {
  noteIdSeq += 1;
  return `ed_${Date.now().toString(36)}_${noteIdSeq}`;
}

function cloneSheet(doc: SheetDocument): SheetDocument {
  return {
    ...doc,
    notes: doc.notes.map((n) => ({ ...n })),
    sections: doc.sections.map((s) => ({ ...s })),
  };
}

function normalizeNotes(notes: SheetNote[]): SheetNote[] {
  return [...notes].sort((a, b) => a.time - b.time || a.keyIdx - b.keyIdx || a.layer - b.layer);
}

interface StudioState {
  // Workspace shell layout
  activeTab: WorkspaceTab;
  libraryOpen: boolean;
  autoPlayDockOpen: boolean;
  keyboardVisible: boolean;

  // Sheet document & library
  sheet: SheetDocument;
  managedSheets: ManagedSheetItem[];
  sheetsDir: string | null;
  discoveredSheets: DiscoveredSheetItem[];
  activeSheetId: string;
  isDirty: boolean;

  // Original reference audio
  origAudioName: string | null;
  origDurationMs: number;
  origPeaks: Float32Array;

  // Playback & timing
  isPlaying: boolean;
  displayTimeMs: number;
  speed: number;
  pitchLevel: number;
  pianoVoicing: PianoVoicing;
  skyVolume: number;
  origVolume: number;
  reverbWet: number;
  syncOffsetMs: number;
  mixPreset: AudioMixPreset;
  layer1Enabled: boolean;
  layer2Enabled: boolean;

  // A-B Loop
  loopStartMs: number | null;
  loopEndMs: number | null;

  // Shared Visual & Notation settings
  notationMode: NotationMode;
  pcKeyLayout: PcKeyLayout;
  waterfallLookaheadMs: number;
  pianoRollPxPerSec: number;
  alwaysOnTop: boolean;
  activeFlashes: Record<number, ActiveKeyFlash>;
  statusToast: string | null;

  // Perform-only Theme Pack settings (Edit tab always uses Default Studio theme)
  performThemeId: ThemePackId;
  customThemes: ThemePack[];
  themeShowTachie: boolean;
  themeShowDecorations: boolean;
  themeTachieOpacity: number;

  // Edit Workspace state (Piano Roll Editor)
  editorTool: EditorTool;
  editorSnapDiv: EditorSnapDiv;
  editorLayer: 1 | 2;
  editorFollowPlayhead: boolean;
  selectedNoteIds: string[];
  hoveredNote: SheetNote | null;
  undoStack: SheetDocument[];
  redoStack: SheetDocument[];

  // PC Window-Handle Auto-Play state (Perform Workspace)
  pcWindows: PcWindowInfo[];
  targetHwnd: number | null;
  selfElevated: boolean;
  dispatchMode: DispatchMode;
  autoPlayHoldMs: number;
  autoPlayCountdownSec: number;
  autoPlayState: AutoPlayStatePayload;
  lastTestResult: TestKeyResult | null;

  // Shell Actions
  setActiveTab: (tab: WorkspaceTab) => void;
  setLibraryOpen: (open: boolean) => void;
  toggleLibraryOpen: () => void;
  setAutoPlayDockOpen: (open: boolean) => void;
  toggleAutoPlayDockOpen: () => void;
  setKeyboardVisible: (visible: boolean) => void;
  toggleKeyboardVisible: () => void;

  // Document & Audio Actions
  loadSheet: (doc: SheetDocument, sheetId?: string) => void;
  createNewSheet: () => void;
  setManagedSheets: (items: ManagedSheetItem[]) => void;
  setSheetsDir: (dir: string | null) => void;
  hydrateManagedSheets: () => Promise<void>;
  reorderManagedSheets: (orderedFileNames: string[]) => Promise<void>;
  moveManagedSheet: (fileName: string, direction: "up" | "down" | "top" | "bottom") => Promise<void>;
  renameManagedSheet: (fileName: string, newName: string) => Promise<ManagedSheetItem | null>;
  duplicateManagedSheet: (fileName: string) => Promise<ManagedSheetItem | null>;
  deleteManagedSheet: (fileName: string) => Promise<void>;
  setDiscoveredSheets: (items: DiscoveredSheetItem[]) => void;
  loadOriginalAudioBuffer: (name: string, buf: ArrayBuffer) => Promise<void>;
  clearOriginalAudio: () => void;
  markSaved: (sourcePath?: string) => void;

  // Playback Actions
  play: () => void;
  pause: () => void;
  togglePlay: () => void;
  stop: () => void;
  seek: (ms: number) => void;
  setDisplayTimeMs: (ms: number) => void;

  setSpeed: (speed: number) => void;
  setPitchLevel: (pl: number) => void;
  setPianoVoicing: (voicing: PianoVoicing) => void;
  setSkyVolume: (v: number) => void;
  setOrigVolume: (v: number) => void;
  setReverbWet: (v: number) => void;
  setSyncOffsetMs: (ms: number) => void;
  setMixPreset: (preset: AudioMixPreset) => void;
  toggleLayer1: () => void;
  toggleLayer2: () => void;

  setLoopStart: (ms: number | null) => void;
  setLoopEnd: (ms: number | null) => void;
  clearLoop: () => void;

  // Shared UI Actions
  setNotationMode: (mode: NotationMode) => void;
  setPcKeyLayout: (layout: PcKeyLayout) => void;
  setWaterfallLookaheadMs: (ms: number) => void;
  setPianoRollPxPerSec: (px: number) => void;
  setAlwaysOnTopState: (v: boolean) => void;
  setHoveredNote: (note: SheetNote | null) => void;
  flashKey: (keyIdx: number, layer: 1 | 2 | 3) => void;
  setToast: (msg: string | null, durationMs?: number) => void;

  // Perform Theme Pack Actions
  setPerformThemeId: (id: ThemePackId) => void;
  setThemeShowTachie: (show: boolean) => void;
  setThemeShowDecorations: (show: boolean) => void;
  setThemeTachieOpacity: (opacity: number) => void;
  hydrateInstalledThemes: () => Promise<void>;
  importThemePackFromJson: (rawJson: string, fallbackName?: string) => Promise<ThemePack>;
  removeCustomTheme: (id: ThemePackId) => Promise<void>;

  // Editor Actions (with Undo/Redo)
  setEditorTool: (tool: EditorTool) => void;
  setEditorSnapDiv: (div: EditorSnapDiv) => void;
  setEditorLayer: (layer: 1 | 2) => void;
  setEditorFollowPlayhead: (follow: boolean) => void;
  setSelectedNoteIds: (ids: string[]) => void;
  clearSelection: () => void;
  selectAllNotes: () => void;

  addNote: (timeMs: number, keyIdx: number, layer?: 1 | 2) => string;
  deleteNotes: (ids: string[]) => void;
  moveNotes: (updates: NoteMoveUpdate[]) => void;
  updateNotesLayer: (ids: string[], layer: 1 | 2) => void;
  transposeNotes: (ids: string[], deltaKey: number) => void;
  nudgeNotesTime: (ids: string[], deltaMs: number) => void;
  quantizeNotes: (ids?: string[]) => number;
  shiftAllNotesMs: (deltaMs: number) => void;
  dedupeNotes: (thresholdMs?: number) => number;
  updateSheetMeta: (patch: Partial<Pick<SheetDocument, "name" | "author" | "bpm" | "pitchLevel">>) => void;
  undo: () => boolean;
  redo: () => boolean;

  // Auto-Play Actions
  setPcWindows: (wins: PcWindowInfo[]) => void;
  setTargetHwnd: (hwnd: number | null) => void;
  setSelfElevated: (v: boolean) => void;
  setDispatchMode: (m: DispatchMode) => void;
  setAutoPlayHoldMs: (ms: number) => void;
  setAutoPlayCountdownSec: (sec: number) => void;
  setAutoPlayState: (st: AutoPlayStatePayload) => void;
  setLastTestResult: (res: TestKeyResult | null) => void;
}

const initialSheet = getCanonFingerstyleSheet();

const INITIAL_AUTOPLAY_STATE: AutoPlayStatePayload = {
  status: "idle",
  countdownRemaining: 0,
  currentTimeMs: 0,
  totalDurationMs: 0,
  notesSent: 0,
  totalNotes: 0,
  targetHwnd: 0,
  dispatchMode: "foreground_send_input",
  message: null,
};

function syncEngine(s: StudioState) {
  const effectiveDuration = Math.max(s.sheet.durationMs, s.origDurationMs);
  const skyVol = s.mixPreset === "orig" ? 0 : s.skyVolume;
  const origVol = s.mixPreset === "sky" ? 0 : s.origVolume;

  skyAudioEngine.updateParams({
    notes: s.sheet.notes,
    pitchLevel: s.pitchLevel,
    pianoVoicing: s.pianoVoicing,
    speed: s.speed,
    skyVolume: skyVol,
    origVolume: origVol,
    reverbWet: s.reverbWet,
    syncOffsetMs: s.syncOffsetMs,
    layer1Enabled: s.layer1Enabled,
    layer2Enabled: s.layer2Enabled,
    loopStartMs: s.loopStartMs,
    loopEndMs: s.loopEndMs,
    durationMs: effectiveDuration,
  });
}

export const useStudioStore = create<StudioState>((set, get) => {
  skyAudioEngine.setCallbacks(
    (keyIdx, layer) => {
      get().flashKey(keyIdx, layer);
    },
    () => {
      set({ isPlaying: false, displayTimeMs: 0 });
    }
  );

  const commitSheetMutation = (
    mutator: (current: SheetDocument) => SheetDocument,
    extraState?: Partial<StudioState>
  ) => {
    const cur = get();
    const snapshot = cloneSheet(cur.sheet);
    const nextDoc = mutator(cloneSheet(cur.sheet));
    nextDoc.notes = normalizeNotes(nextDoc.notes);
    nextDoc.durationMs = computeSheetDurationMs(nextDoc.notes, nextDoc.bpm);

    const nextUndo = [...cur.undoStack, snapshot].slice(-MAX_UNDO_HISTORY);
    set({
      sheet: nextDoc,
      isDirty: true,
      undoStack: nextUndo,
      redoStack: [],
      ...(extraState ?? {}),
    });
    syncEngine(get());
  };

  const store: StudioState = {
    activeTab: "perform",
    libraryOpen: true,
    autoPlayDockOpen: true,
    keyboardVisible: true,

    sheet: initialSheet,
    managedSheets: [],
    sheetsDir: null,
    discoveredSheets: [],
    activeSheetId: "builtin_canon",
    isDirty: false,

    origAudioName: null,
    origDurationMs: 0,
    origPeaks: new Float32Array(0),

    isPlaying: false,
    displayTimeMs: 0,
    speed: 1.0,
    pitchLevel: initialSheet.pitchLevel,
    pianoVoicing: "neutral",
    skyVolume: 0.85,
    origVolume: 0.55,
    reverbWet: 0.14,
    syncOffsetMs: 0,
    mixPreset: "both",
    layer1Enabled: true,
    layer2Enabled: true,

    loopStartMs: null,
    loopEndMs: null,

    notationMode: "jianpu",
    pcKeyLayout: "yuiop",
    waterfallLookaheadMs: 2400,
    pianoRollPxPerSec: 135,
    alwaysOnTop: false,
    activeFlashes: {},
    statusToast: null,

    performThemeId: loadInitialThemeId(),
    customThemes: [],
    themeShowTachie: loadInitialBool(STORAGE_SHOW_TACHIE, true),
    themeShowDecorations: loadInitialBool(STORAGE_SHOW_DECORATIONS, true),
    themeTachieOpacity: loadInitialOpacity(),

    editorTool: "select",
    editorSnapDiv: 4,
    editorLayer: 1,
    editorFollowPlayhead: true,
    selectedNoteIds: [],
    hoveredNote: null,
    undoStack: [],
    redoStack: [],

    pcWindows: [],
    targetHwnd: null,
    selfElevated: false,
    dispatchMode: "foreground_send_input",
    autoPlayHoldMs: 45,
    autoPlayCountdownSec: 2,
    autoPlayState: INITIAL_AUTOPLAY_STATE,
    lastTestResult: null,

    setActiveTab: (activeTab) => set({ activeTab }),
    setLibraryOpen: (libraryOpen) => set({ libraryOpen }),
    toggleLibraryOpen: () => set((s) => ({ libraryOpen: !s.libraryOpen })),
    setAutoPlayDockOpen: (autoPlayDockOpen) => set({ autoPlayDockOpen }),
    toggleAutoPlayDockOpen: () => set((s) => ({ autoPlayDockOpen: !s.autoPlayDockOpen })),
    setKeyboardVisible: (keyboardVisible) => set({ keyboardVisible }),
    toggleKeyboardVisible: () => set((s) => ({ keyboardVisible: !s.keyboardVisible })),

    loadSheet: (doc, sheetId) => {
      skyAudioEngine.stop();
      set({
        sheet: doc,
        activeSheetId: sheetId ?? doc.sourcePath ?? doc.name,
        pitchLevel: doc.pitchLevel,
        isPlaying: false,
        displayTimeMs: 0,
        loopStartMs: null,
        loopEndMs: null,
        selectedNoteIds: [],
        hoveredNote: null,
        isDirty: false,
        undoStack: [],
        redoStack: [],
      });
      syncEngine(get());
    },

    createNewSheet: () => {
      skyAudioEngine.stop();
      const blank = createEmptySheet("未命名琴谱", 120, 0);
      set({
        sheet: blank,
        activeSheetId: `new_${Date.now()}`,
        pitchLevel: blank.pitchLevel,
        activeTab: "edit",
        editorTool: "draw",
        isPlaying: false,
        displayTimeMs: 0,
        loopStartMs: null,
        loopEndMs: null,
        selectedNoteIds: [],
        hoveredNote: null,
        isDirty: true,
        undoStack: [],
        redoStack: [],
      });
      syncEngine(get());
    },

    setManagedSheets: (managedSheets) => set({ managedSheets }),
    setSheetsDir: (sheetsDir) => set({ sheetsDir }),

    hydrateManagedSheets: async () => {
      const [dir, items] = await Promise.all([getSheetsDir(), listManagedSheets()]);
      set({ sheetsDir: dir, managedSheets: items });
    },

    reorderManagedSheets: async (orderedFileNames) => {
      const current = get().managedSheets;
      const byName = new Map(current.map((item) => [item.fileName, item]));
      const optimistic: ManagedSheetItem[] = [];
      const seen = new Set<string>();
      for (const fname of orderedFileNames) {
        const hit = byName.get(fname);
        if (hit && !seen.has(fname)) {
          seen.add(fname);
          optimistic.push(hit);
        }
      }
      for (const item of current) {
        if (!seen.has(item.fileName)) {
          optimistic.push(item);
        }
      }
      set({ managedSheets: optimistic });
      try {
        const persisted = await reorderManagedSheetsBridge(optimistic.map((i) => i.fileName));
        set({ managedSheets: persisted });
      } catch (err) {
        set({ managedSheets: current });
        throw err;
      }
    },

    moveManagedSheet: async (fileName, direction) => {
      const list = get().managedSheets;
      const idx = list.findIndex((i) => i.fileName === fileName);
      if (idx === -1) return;
      const names = list.map((i) => i.fileName);
      let targetIdx = idx;
      if (direction === "up") targetIdx = Math.max(0, idx - 1);
      else if (direction === "down") targetIdx = Math.min(names.length - 1, idx + 1);
      else if (direction === "top") targetIdx = 0;
      else if (direction === "bottom") targetIdx = names.length - 1;
      if (targetIdx === idx) return;
      const [moved] = names.splice(idx, 1);
      names.splice(targetIdx, 0, moved);
      await get().reorderManagedSheets(names);
    },

    renameManagedSheet: async (fileName, newName) => {
      const updated = await renameManagedSheetBridge(fileName, newName);
      const items = await listManagedSheets();
      const oldId = `sheet:${fileName}`;
      set((s) => {
        const isActive = s.activeSheetId === oldId;
        return {
          managedSheets: items,
          activeSheetId: isActive ? updated.id : s.activeSheetId,
          sheet: isActive
            ? { ...s.sheet, name: updated.displayName, sourcePath: updated.sheetPath }
            : s.sheet,
        };
      });
      return updated;
    },

    duplicateManagedSheet: async (fileName) => {
      const copy = await duplicateManagedSheetBridge(fileName);
      const items = await listManagedSheets();
      set({ managedSheets: items });
      return copy;
    },

    deleteManagedSheet: async (fileName) => {
      const prevList = get().managedSheets;
      const deletedIdx = prevList.findIndex((i) => i.fileName === fileName);
      const deletedId = `sheet:${fileName}`;
      const wasActive = get().activeSheetId === deletedId;

      await deleteManagedSheetBridge(fileName);
      const nextList = await listManagedSheets();
      set({ managedSheets: nextList });

      if (wasActive) {
        const fallbackItem =
          nextList[Math.min(deletedIdx, nextList.length - 1)] ?? nextList[0] ?? null;
        if (fallbackItem) {
          try {
            const text = await readManagedSheetText(fallbackItem);
            const doc = parseSkyStudioText(text, fallbackItem.displayName, fallbackItem.sheetPath);
            get().loadSheet({ ...doc, name: fallbackItem.displayName }, fallbackItem.id);
            get().clearOriginalAudio();
            return;
          } catch {
            // Fall back to built-in Canon below if next sheet cannot be read
          }
        }
        get().clearOriginalAudio();
        get().loadSheet(getCanonFingerstyleSheet(), "builtin_canon");
      }
    },

    setDiscoveredSheets: (items) => set({ discoveredSheets: items }),

    loadOriginalAudioBuffer: async (name, buf) => {
      const { durationMs, peaks } = await skyAudioEngine.loadOriginalAudio(buf);
      set({ origAudioName: name, origDurationMs: durationMs, origPeaks: peaks });
      syncEngine(get());
    },

    clearOriginalAudio: () => {
      skyAudioEngine.clearOriginalAudio();
      set({ origAudioName: null, origDurationMs: 0, origPeaks: new Float32Array(0) });
      syncEngine(get());
    },

    markSaved: (sourcePath) => {
      set((s) => ({
        isDirty: false,
        sheet: sourcePath ? { ...s.sheet, sourcePath } : s.sheet,
      }));
    },

    play: () => {
      syncEngine(get());
      skyAudioEngine.play(get().displayTimeMs);
      set({ isPlaying: true });
    },

    pause: () => {
      skyAudioEngine.pause();
      set({ isPlaying: false, displayTimeMs: skyAudioEngine.getCurrentTimeMs() });
    },

    togglePlay: () => {
      if (get().isPlaying) get().pause();
      else get().play();
    },

    stop: () => {
      skyAudioEngine.stop();
      set({ isPlaying: false, displayTimeMs: 0 });
    },

    seek: (ms) => {
      const maxDur = Math.max(get().sheet.durationMs, get().origDurationMs);
      const clamped = Math.max(0, Math.min(maxDur, ms));
      skyAudioEngine.seek(clamped);
      set({ displayTimeMs: clamped });
    },

    setDisplayTimeMs: (ms) => set({ displayTimeMs: ms }),

    setSpeed: (speed) => {
      const clamped = Math.max(0.25, Math.min(2.0, Number(speed.toFixed(2))));
      set({ speed: clamped });
      syncEngine(get());
      const st = get().autoPlayState.status;
      if (st === "playing" || st === "paused" || st === "countdown") {
        void autoplaySetSpeed(clamped);
      }
    },
    setPitchLevel: (pl) => {
      set({ pitchLevel: ((pl % 12) + 12) % 12 });
      syncEngine(get());
    },
    setPianoVoicing: (pianoVoicing) => {
      set({ pianoVoicing });
      syncEngine(get());
    },
    setSkyVolume: (skyVolume) => {
      set({ skyVolume });
      syncEngine(get());
    },
    setOrigVolume: (origVolume) => {
      set({ origVolume });
      syncEngine(get());
    },
    setReverbWet: (reverbWet) => {
      set({ reverbWet });
      syncEngine(get());
    },
    setSyncOffsetMs: (syncOffsetMs) => {
      set({ syncOffsetMs });
      syncEngine(get());
    },
    setMixPreset: (mixPreset) => {
      set({ mixPreset });
      syncEngine(get());
    },
    toggleLayer1: () => {
      set((s) => ({ layer1Enabled: !s.layer1Enabled }));
      syncEngine(get());
    },
    toggleLayer2: () => {
      set((s) => ({ layer2Enabled: !s.layer2Enabled }));
      syncEngine(get());
    },

    setLoopStart: (ms) => {
      set({ loopStartMs: ms });
      syncEngine(get());
    },
    setLoopEnd: (ms) => {
      set({ loopEndMs: ms });
      syncEngine(get());
    },
    clearLoop: () => {
      set({ loopStartMs: null, loopEndMs: null });
      syncEngine(get());
    },

    setNotationMode: (notationMode) => set({ notationMode }),
    setPcKeyLayout: (pcKeyLayout) => set({ pcKeyLayout }),
    setWaterfallLookaheadMs: (waterfallLookaheadMs) => set({ waterfallLookaheadMs }),
    setPianoRollPxPerSec: (pianoRollPxPerSec) =>
      set({ pianoRollPxPerSec: Math.max(45, Math.min(420, Math.round(pianoRollPxPerSec))) }),
    setAlwaysOnTopState: (alwaysOnTop) => set({ alwaysOnTop }),
    setHoveredNote: (hoveredNote) => set({ hoveredNote }),

    flashKey: (keyIdx, layer) => {
      const now = performance.now();
      set((s) => ({
        activeFlashes: {
          ...s.activeFlashes,
          [keyIdx]: { layer, triggeredAt: now },
        },
      }));
    },

    setToast: (statusToast, durationMs = DEFAULT_TOAST_DURATION_MS) => {
      if (toastDismissTimer !== null) {
        clearTimeout(toastDismissTimer);
        toastDismissTimer = null;
      }
      set({ statusToast });
      if (statusToast !== null && durationMs > 0) {
        toastDismissTimer = setTimeout(() => {
          toastDismissTimer = null;
          if (get().statusToast === statusToast) {
            set({ statusToast: null });
          }
        }, durationMs);
      }
    },

    // --- Perform Theme Pack Actions ---
    setPerformThemeId: (performThemeId) => {
      writeStorage(STORAGE_THEME_ID, performThemeId);
      set({ performThemeId });
    },
    setThemeShowTachie: (themeShowTachie) => {
      writeStorage(STORAGE_SHOW_TACHIE, String(themeShowTachie));
      set({ themeShowTachie });
    },
    setThemeShowDecorations: (themeShowDecorations) => {
      writeStorage(STORAGE_SHOW_DECORATIONS, String(themeShowDecorations));
      set({ themeShowDecorations });
    },
    setThemeTachieOpacity: (opacity) => {
      const clamped = Math.max(0.2, Math.min(1, Number(opacity.toFixed(2))));
      writeStorage(STORAGE_TACHIE_OPACITY, String(clamped));
      set({ themeTachieOpacity: clamped });
    },

    hydrateInstalledThemes: async () => {
      const rawList = await listInstalledThemesRaw();
      const parsed: ThemePack[] = [];
      for (const raw of rawList) {
        try {
          parsed.push(parseThemePackJson(raw));
        } catch (err) {
          console.warn("Skipped invalid installed theme pack:", err);
        }
      }
      set((s) => {
        const currentValid =
          s.performThemeId === "default" || parsed.some((p) => p.id === s.performThemeId);
        return {
          customThemes: parsed,
          performThemeId: currentValid ? s.performThemeId : "default",
        };
      });
    },

    importThemePackFromJson: async (rawJson, fallbackName) => {
      const pack = parseThemePackJson(rawJson, fallbackName);
      const serialized = JSON.stringify(pack);
      await saveInstalledThemeRaw(pack.id, serialized);
      writeStorage(STORAGE_THEME_ID, pack.id);
      set((s) => {
        const nextList = [...s.customThemes.filter((t) => t.id !== pack.id), pack];
        return {
          customThemes: nextList,
          performThemeId: pack.id,
          themeTachieOpacity: pack.tachie?.defaultOpacity ?? s.themeTachieOpacity,
        };
      });
      return pack;
    },

    removeCustomTheme: async (id) => {
      if (id === "default") return;
      await deleteInstalledThemeRaw(id);
      set((s) => {
        const nextList = s.customThemes.filter((t) => t.id !== id);
        const nextActive = s.performThemeId === id ? "default" : s.performThemeId;
        if (nextActive !== s.performThemeId) {
          writeStorage(STORAGE_THEME_ID, nextActive);
        }
        return {
          customThemes: nextList,
          performThemeId: nextActive,
        };
      });
    },

    // --- Editor Actions ---
    setEditorTool: (editorTool) => set({ editorTool }),
    setEditorSnapDiv: (editorSnapDiv) => set({ editorSnapDiv }),
    setEditorLayer: (editorLayer) => set({ editorLayer }),
    setEditorFollowPlayhead: (editorFollowPlayhead) => set({ editorFollowPlayhead }),
    setSelectedNoteIds: (selectedNoteIds) => set({ selectedNoteIds }),
    clearSelection: () => set({ selectedNoteIds: [] }),
    selectAllNotes: () => set((s) => ({ selectedNoteIds: s.sheet.notes.map((n) => n.id) })),

    addNote: (timeMs, keyIdx, layer) => {
      const clampedKey = Math.max(0, Math.min(14, Math.round(keyIdx)));
      const clampedTime = Math.max(0, Math.round(timeMs));
      const targetLayer = layer ?? get().editorLayer;
      const id = nextNoteId();
      commitSheetMutation(
        (doc) => {
          // Avoid exact duplicate on same key & 10ms slot
          const existing = doc.notes.find(
            (n) => n.keyIdx === clampedKey && Math.abs(n.time - clampedTime) <= 10
          );
          if (existing) {
            return doc;
          }
          doc.notes.push({
            id,
            time: clampedTime,
            keyIdx: clampedKey,
            layer: targetLayer,
          });
          return doc;
        },
        { selectedNoteIds: [id] }
      );
      return id;
    },

    deleteNotes: (ids) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      commitSheetMutation(
        (doc) => {
          doc.notes = doc.notes.filter((n) => !idSet.has(n.id));
          return doc;
        },
        {
          selectedNoteIds: get().selectedNoteIds.filter((id) => !idSet.has(id)),
          hoveredNote: get().hoveredNote && idSet.has(get().hoveredNote!.id) ? null : get().hoveredNote,
        }
      );
    },

    moveNotes: (updates) => {
      if (updates.length === 0) return;
      const map = new Map(updates.map((u) => [u.id, u]));
      commitSheetMutation((doc) => {
        doc.notes = doc.notes.map((n) => {
          const upd = map.get(n.id);
          if (!upd) return n;
          return {
            ...n,
            time: Math.max(0, Math.round(upd.time)),
            keyIdx: Math.max(0, Math.min(14, Math.round(upd.keyIdx))),
          };
        });
        return doc;
      });
    },

    updateNotesLayer: (ids, layer) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      commitSheetMutation((doc) => {
        doc.notes = doc.notes.map((n) => (idSet.has(n.id) ? { ...n, layer } : n));
        return doc;
      });
    },

    transposeNotes: (ids, deltaKey) => {
      if (ids.length === 0 || deltaKey === 0) return;
      const idSet = new Set(ids);
      commitSheetMutation((doc) => {
        doc.notes = doc.notes.map((n) =>
          idSet.has(n.id)
            ? { ...n, keyIdx: Math.max(0, Math.min(14, n.keyIdx + deltaKey)) }
            : n
        );
        return doc;
      });
    },

    nudgeNotesTime: (ids, deltaMs) => {
      if (ids.length === 0 || deltaMs === 0) return;
      const idSet = new Set(ids);
      commitSheetMutation((doc) => {
        doc.notes = doc.notes.map((n) =>
          idSet.has(n.id) ? { ...n, time: Math.max(0, Math.round(n.time + deltaMs)) } : n
        );
        return doc;
      });
    },

    quantizeNotes: (ids) => {
      const state = get();
      const div = state.editorSnapDiv === 0 ? 4 : state.editorSnapDiv;
      const stepMs = (60000 / Math.max(30, state.sheet.bpm)) / div;
      const targetIds = ids && ids.length > 0 ? new Set(ids) : null;
      let changed = 0;

      commitSheetMutation((doc) => {
        doc.notes = doc.notes.map((n) => {
          if (targetIds && !targetIds.has(n.id)) return n;
          const snapped = Math.max(0, Math.round(Math.round(n.time / stepMs) * stepMs));
          if (snapped !== n.time) changed += 1;
          return { ...n, time: snapped };
        });
        return doc;
      });
      return changed;
    },

    shiftAllNotesMs: (deltaMs) => {
      if (deltaMs === 0) return;
      commitSheetMutation((doc) => {
        doc.notes = doc.notes.map((n) => ({
          ...n,
          time: Math.max(0, Math.round(n.time + deltaMs)),
        }));
        return doc;
      });
    },

    dedupeNotes: (thresholdMs = 15) => {
      let removed = 0;
      commitSheetMutation((doc) => {
        const sorted = normalizeNotes(doc.notes);
        const kept: SheetNote[] = [];
        for (const n of sorted) {
          const dup = kept.some(
            (k) => k.keyIdx === n.keyIdx && Math.abs(k.time - n.time) <= thresholdMs
          );
          if (dup) {
            removed += 1;
          } else {
            kept.push(n);
          }
        }
        doc.notes = kept;
        return doc;
      });
      return removed;
    },

    updateSheetMeta: (patch) => {
      commitSheetMutation(
        (doc) => {
          if (patch.name !== undefined) doc.name = patch.name;
          if (patch.author !== undefined) doc.author = patch.author;
          if (patch.bpm !== undefined) {
            doc.bpm = Math.max(30, Math.min(300, Math.round(patch.bpm)));
          }
          if (patch.pitchLevel !== undefined) {
            doc.pitchLevel = ((patch.pitchLevel % 12) + 12) % 12;
          }
          return doc;
        },
        patch.pitchLevel !== undefined ? { pitchLevel: ((patch.pitchLevel % 12) + 12) % 12 } : undefined
      );
    },

    undo: () => {
      const cur = get();
      if (cur.undoStack.length === 0) return false;
      const previous = cur.undoStack[cur.undoStack.length - 1];
      const nextUndo = cur.undoStack.slice(0, -1);
      const nextRedo = [...cur.redoStack, cloneSheet(cur.sheet)].slice(-MAX_UNDO_HISTORY);
      const validIds = new Set(previous.notes.map((n) => n.id));
      set({
        sheet: previous,
        pitchLevel: previous.pitchLevel,
        undoStack: nextUndo,
        redoStack: nextRedo,
        selectedNoteIds: cur.selectedNoteIds.filter((id) => validIds.has(id)),
        isDirty: nextUndo.length > 0,
      });
      syncEngine(get());
      return true;
    },

    redo: () => {
      const cur = get();
      if (cur.redoStack.length === 0) return false;
      const next = cur.redoStack[cur.redoStack.length - 1];
      const nextRedo = cur.redoStack.slice(0, -1);
      const nextUndo = [...cur.undoStack, cloneSheet(cur.sheet)].slice(-MAX_UNDO_HISTORY);
      const validIds = new Set(next.notes.map((n) => n.id));
      set({
        sheet: next,
        pitchLevel: next.pitchLevel,
        undoStack: nextUndo,
        redoStack: nextRedo,
        selectedNoteIds: cur.selectedNoteIds.filter((id) => validIds.has(id)),
        isDirty: true,
      });
      syncEngine(get());
      return true;
    },

    // --- Auto-Play Actions ---
    setPcWindows: (pcWindows) => set({ pcWindows }),
    setTargetHwnd: (targetHwnd) => set({ targetHwnd }),
    setSelfElevated: (selfElevated) => set({ selfElevated }),
    setDispatchMode: (dispatchMode) => set({ dispatchMode }),
    setAutoPlayHoldMs: (autoPlayHoldMs) => set({ autoPlayHoldMs: Math.max(15, Math.min(160, autoPlayHoldMs)) }),
    setAutoPlayCountdownSec: (autoPlayCountdownSec) =>
      set({ autoPlayCountdownSec: Math.max(0, Math.min(10, autoPlayCountdownSec)) }),
    setAutoPlayState: (autoPlayState) => set({ autoPlayState }),
    setLastTestResult: (lastTestResult) => set({ lastTestResult }),
  };

  syncEngine(store);
  return store;
});
