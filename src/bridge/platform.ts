/**
 * Platform abstraction layer: seamlessly runs inside Tauri v2 Desktop (native FS, Win32 HWND detection,
 * always-on-top window, Win32 keyboard simulation auto-play) AND gracefully falls back to Browser APIs during `bun dev`.
 */

import { decodeSheetBytes, encodeUtf16LeWithBom, parseSkyStudioText } from "@/core/sheetParser";
import { PcKeyLayout } from "@/core/skyTheory";

export interface DiscoveredSheetItem {
  id: string;
  name: string;
  category: string;
  sheetPath: string;
  pairedAudioPath?: string | null;
}

export interface ManagedSheetItem {
  id: string;
  fileName: string;
  displayName: string;
  sheetPath: string;
  format: string;
  bpm?: number | null;
  pitchLevel?: number | null;
  noteCount?: number | null;
  pairedAudioPath?: string | null;
  modifiedMs: number;
}

export interface ImportSheetResult {
  item: ManagedSheetItem;
  copied: boolean;
  alreadyInLibrary: boolean;
}

export interface PickedSheetFile {
  name: string;
  text?: string;
  bytes?: Uint8Array;
  path?: string;
}

export interface PcWindowInfo {
  hwnd: number;
  pid: number;
  processName: string;
  title: string;
  className: string;
  isSkyCandidate: boolean;
  isElevated: boolean;
  uipiBlocked: boolean;
}

export interface PrivilegeStatus {
  selfElevated: boolean;
}

export type DispatchMode = "foreground_send_input" | "post_message" | "foreground_post_message";

export interface AutoPlayNotePayload {
  timeMs: number;
  keyIdx: number;
  layer: number;
}

export interface AutoPlayStartRequest {
  targetHwnd: number;
  dispatchMode: DispatchMode;
  keyLayout: PcKeyLayout;
  customKeys?: string[] | null;
  speed: number;
  startTimeMs: number;
  holdMs?: number;
  countdownSec?: number;
  pauseOnFocusLoss?: boolean;
  notes: AutoPlayNotePayload[];
}

export interface TestKeyRequest {
  targetHwnd: number;
  dispatchMode: DispatchMode;
  keyLayout: PcKeyLayout;
  customKeys?: string[] | null;
  keyIdx: number;
  holdMs?: number;
}

export interface TestKeyResult {
  ok: boolean;
  keyIdx: number;
  keyLabel: string;
  vk: number;
  scancode: number;
  dispatchMode: string;
  windowValid: boolean;
  uipiBlocked: boolean;
  foregroundMatched: boolean;
  message: string;
}

export interface AutoPlayStatePayload {
  status: "idle" | "countdown" | "playing" | "paused" | "stopped" | "finished" | "error";
  countdownRemaining: number;
  currentTimeMs: number;
  totalDurationMs: number;
  notesSent: number;
  totalNotes: number;
  targetHwnd: number;
  dispatchMode: string;
  message?: string | null;
}

export interface AutoPlayNoteEvent {
  keyIdx: number;
  layer: number;
  timeMs: number;
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function tauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

export async function listProjectSheets(): Promise<DiscoveredSheetItem[]> {
  if (!isTauriRuntime()) return [];
  try {
    return await tauriInvoke<DiscoveredSheetItem[]>("list_project_sheets");
  } catch (err) {
    console.warn("list_project_sheets failed:", err);
    return [];
  }
}

// ---------------------------------------------------------------------------
// Managed `sheets/` Library Bridge (Tauri `<exe_dir>/sheets` + Browser fallback)
// ---------------------------------------------------------------------------

const BROWSER_SHEETS_STORAGE_KEY = "skytune.managedSheets.v1";

interface BrowserStoredSheet {
  fileName: string;
  displayName: string;
  content: string;
  format: string;
  bpm?: number | null;
  pitchLevel?: number | null;
  noteCount?: number | null;
  modifiedMs: number;
}

interface BrowserSheetsStore {
  order: string[];
  items: Record<string, BrowserStoredSheet>;
}

function readBrowserSheetsStore(): BrowserSheetsStore {
  try {
    if (typeof window === "undefined" || !window.localStorage) {
      return { order: [], items: {} };
    }
    const raw = window.localStorage.getItem(BROWSER_SHEETS_STORAGE_KEY);
    if (!raw) return { order: [], items: {} };
    const parsed = JSON.parse(raw) as Partial<BrowserSheetsStore>;
    return {
      order: Array.isArray(parsed.order) ? parsed.order : [],
      items: parsed.items && typeof parsed.items === "object" ? parsed.items : {},
    };
  } catch {
    return { order: [], items: {} };
  }
}

function writeBrowserSheetsStore(store: BrowserSheetsStore): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(BROWSER_SHEETS_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore browser localStorage quota errors
  }
}

function sanitizeBrowserStem(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1F]+/g, "_")
    .replace(/\.+$/, "")
    .trim();
  return cleaned.slice(0, 120) || "sheet";
}

function splitBrowserStemAndExt(fileName: string): { stem: string; ext: string } {
  const dot = fileName.lastIndexOf(".");
  const rawExt = dot > 0 ? fileName.slice(dot + 1).toLowerCase() : "skytune";
  const ext = ["skytune", "json", "txt", "skysheet"].includes(rawExt) ? rawExt : "skytune";
  const rawStem = dot > 0 ? fileName.slice(0, dot) : fileName;
  return { stem: sanitizeBrowserStem(rawStem), ext };
}

function toBrowserManagedItem(s: BrowserStoredSheet): ManagedSheetItem {
  return {
    id: `sheet:${s.fileName}`,
    fileName: s.fileName,
    displayName: s.displayName,
    sheetPath: `sheets/${s.fileName}`,
    format: s.format,
    bpm: s.bpm ?? null,
    pitchLevel: s.pitchLevel ?? null,
    noteCount: s.noteCount ?? null,
    pairedAudioPath: null,
    modifiedMs: s.modifiedMs,
  };
}

function inspectBrowserSheetMeta(content: string, fallbackName: string, fileName: string) {
  try {
    const doc = parseSkyStudioText(content, fallbackName, fileName);
    return {
      displayName: doc.name || fallbackName,
      bpm: doc.bpm,
      pitchLevel: doc.pitchLevel,
      noteCount: doc.notes.length,
    };
  } catch {
    return {
      displayName: fallbackName,
      bpm: null,
      pitchLevel: null,
      noteCount: null,
    };
  }
}

function listBrowserManagedSheets(): ManagedSheetItem[] {
  const store = readBrowserSheetsStore();
  const seen = new Set<string>();
  const ordered: ManagedSheetItem[] = [];
  for (const fname of store.order) {
    const item = store.items[fname];
    if (item && !seen.has(fname)) {
      seen.add(fname);
      ordered.push(toBrowserManagedItem(item));
    }
  }
  for (const [fname, item] of Object.entries(store.items)) {
    if (!seen.has(fname)) {
      ordered.push(toBrowserManagedItem(item));
    }
  }
  return ordered;
}

export async function getSheetsDir(): Promise<string | null> {
  if (!isTauriRuntime()) return "sheets (浏览器本地存储)";
  try {
    return await tauriInvoke<string>("get_sheets_dir");
  } catch (err) {
    console.warn("get_sheets_dir failed:", err);
    return null;
  }
}

export async function listManagedSheets(): Promise<ManagedSheetItem[]> {
  if (isTauriRuntime()) {
    try {
      return await tauriInvoke<ManagedSheetItem[]>("list_managed_sheets");
    } catch (err) {
      console.warn("list_managed_sheets failed:", err);
      return [];
    }
  }
  return listBrowserManagedSheets();
}

export async function readManagedSheetText(item: ManagedSheetItem): Promise<string> {
  if (isTauriRuntime()) {
    return readLocalSheetText(item.sheetPath);
  }
  const store = readBrowserSheetsStore();
  const found = store.items[item.fileName];
  if (!found) {
    throw new Error(`找不到曲库文件：${item.fileName}`);
  }
  return found.content;
}

export async function importSheetFileToLibrary(sourcePath: string): Promise<ImportSheetResult> {
  if (!isTauriRuntime()) {
    throw new Error("importSheetFileToLibrary requires Tauri desktop runtime.");
  }
  return tauriInvoke<ImportSheetResult>("import_sheet_file", { sourcePath });
}

export async function importSheetBytesToLibrary(
  fileName: string,
  bytes: Uint8Array,
  decodedText?: string
): Promise<ImportSheetResult> {
  if (isTauriRuntime()) {
    return tauriInvoke<ImportSheetResult>("import_sheet_bytes", {
      fileName,
      bytes: Array.from(bytes),
    });
  }

  const content = decodedText ?? decodeSheetBytes(bytes);
  const { stem, ext } = splitBrowserStemAndExt(fileName);
  const desired = `${stem}.${ext}`;
  const store = readBrowserSheetsStore();

  const existing = store.items[desired];
  if (existing && existing.content === content) {
    if (!store.order.includes(desired)) {
      store.order = [desired, ...store.order];
      writeBrowserSheetsStore(store);
    }
    return { item: toBrowserManagedItem(existing), copied: false, alreadyInLibrary: true };
  }

  let targetName = desired;
  let seq = 2;
  while (store.items[targetName]) {
    targetName = `${stem} (${seq}).${ext}`;
    seq += 1;
  }

  const meta = inspectBrowserSheetMeta(content, stem.replace(/_sky_studio$/i, ""), targetName);
  const stored: BrowserStoredSheet = {
    fileName: targetName,
    displayName: meta.displayName,
    content,
    format: ext,
    bpm: meta.bpm,
    pitchLevel: meta.pitchLevel,
    noteCount: meta.noteCount,
    modifiedMs: Date.now(),
  };
  store.items[targetName] = stored;
  store.order = [targetName, ...store.order.filter((n) => n !== targetName)];
  writeBrowserSheetsStore(store);
  return { item: toBrowserManagedItem(stored), copied: true, alreadyInLibrary: false };
}

export async function saveManagedSheetContent(
  fileName: string,
  content: string,
  utf16le: boolean
): Promise<ManagedSheetItem> {
  if (isTauriRuntime()) {
    return tauriInvoke<ManagedSheetItem>("save_managed_sheet", {
      fileName,
      content,
      utf16le,
    });
  }

  const store = readBrowserSheetsStore();
  const { stem, ext } = splitBrowserStemAndExt(fileName);
  const safeName = `${stem}.${ext}`;
  const existing = store.items[safeName];
  const meta = inspectBrowserSheetMeta(content, existing?.displayName ?? stem, safeName);
  const stored: BrowserStoredSheet = {
    fileName: safeName,
    displayName: existing?.displayName || meta.displayName,
    content,
    format: ext,
    bpm: meta.bpm,
    pitchLevel: meta.pitchLevel,
    noteCount: meta.noteCount,
    modifiedMs: Date.now(),
  };
  store.items[safeName] = stored;
  if (!store.order.includes(safeName)) {
    store.order = [safeName, ...store.order];
  }
  writeBrowserSheetsStore(store);
  return toBrowserManagedItem(stored);
}

export async function deleteManagedSheet(fileName: string): Promise<void> {
  if (isTauriRuntime()) {
    await tauriInvoke("delete_managed_sheet", { fileName });
    return;
  }
  const store = readBrowserSheetsStore();
  delete store.items[fileName];
  store.order = store.order.filter((n) => n !== fileName);
  writeBrowserSheetsStore(store);
}

export async function reorderManagedSheets(
  orderedFileNames: string[]
): Promise<ManagedSheetItem[]> {
  if (isTauriRuntime()) {
    return tauriInvoke<ManagedSheetItem[]>("reorder_managed_sheets", { orderedFileNames });
  }
  const store = readBrowserSheetsStore();
  const nextOrder: string[] = [];
  const seen = new Set<string>();
  for (const name of orderedFileNames) {
    if (store.items[name] && !seen.has(name)) {
      seen.add(name);
      nextOrder.push(name);
    }
  }
  for (const name of store.order) {
    if (store.items[name] && !seen.has(name)) {
      seen.add(name);
      nextOrder.push(name);
    }
  }
  store.order = nextOrder;
  writeBrowserSheetsStore(store);
  return listBrowserManagedSheets();
}

export async function renameManagedSheet(
  fileName: string,
  newName: string
): Promise<ManagedSheetItem> {
  if (isTauriRuntime()) {
    return tauriInvoke<ManagedSheetItem>("rename_managed_sheet", { fileName, newName });
  }
  const store = readBrowserSheetsStore();
  const existing = store.items[fileName];
  if (!existing) throw new Error(`找不到要重命名的曲谱：${fileName}`);
  const trimmed = newName.trim();
  if (!trimmed) throw new Error("曲谱名称不能为空");

  const { ext } = splitBrowserStemAndExt(fileName);
  const desiredStem = sanitizeBrowserStem(trimmed);
  let targetName = `${desiredStem}.${ext}`;
  if (targetName !== fileName) {
    let seq = 2;
    while (store.items[targetName]) {
      targetName = `${desiredStem} (${seq}).${ext}`;
      seq += 1;
    }
    delete store.items[fileName];
    store.order = store.order.map((n) => (n === fileName ? targetName : n));
  }
  const updated: BrowserStoredSheet = {
    ...existing,
    fileName: targetName,
    displayName: trimmed,
    modifiedMs: Date.now(),
  };
  store.items[targetName] = updated;
  writeBrowserSheetsStore(store);
  return toBrowserManagedItem(updated);
}

export async function duplicateManagedSheet(fileName: string): Promise<ManagedSheetItem> {
  if (isTauriRuntime()) {
    return tauriInvoke<ManagedSheetItem>("duplicate_managed_sheet", { fileName });
  }
  const store = readBrowserSheetsStore();
  const existing = store.items[fileName];
  if (!existing) throw new Error(`找不到要复制的曲谱：${fileName}`);

  const { stem, ext } = splitBrowserStemAndExt(fileName);
  let targetName = `${stem} (副本).${ext}`;
  let seq = 2;
  while (store.items[targetName]) {
    targetName = `${stem} (副本) (${seq}).${ext}`;
    seq += 1;
  }
  const copy: BrowserStoredSheet = {
    ...existing,
    fileName: targetName,
    displayName: `${existing.displayName} (副本)`,
    modifiedMs: Date.now(),
  };
  store.items[targetName] = copy;
  const idx = store.order.indexOf(fileName);
  if (idx >= 0) {
    store.order.splice(idx + 1, 0, targetName);
  } else {
    store.order.unshift(targetName);
  }
  writeBrowserSheetsStore(store);
  return toBrowserManagedItem(copy);
}

export async function openSheetsFolder(selectFile?: string): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  try {
    await tauriInvoke("open_sheets_folder", { selectFile: selectFile ?? null });
    return true;
  } catch (err) {
    console.warn("open_sheets_folder failed:", err);
    return false;
  }
}

export async function readLocalSheetText(path: string): Promise<string> {
  if (!isTauriRuntime()) {
    throw new Error("readLocalSheetText requires Tauri desktop runtime.");
  }
  return tauriInvoke<string>("read_sheet_file", { path });
}

export async function saveSheetFile(
  suggestedStem: string,
  contentText: string,
  format: "skytune" | "json" | "txt"
): Promise<{ savedPath?: string; fileName: string } | null> {
  const safeStem = suggestedStem.replace(/[<>:"/\\|?*]+/g, "_").trim() || "sky_sheet";
  const defaultFileName =
    format === "skytune"
      ? `${safeStem}.skytune`
      : format === "txt"
        ? `${safeStem}_sky_studio.txt`
        : `${safeStem}_sky_studio.json`;

  if (isTauriRuntime()) {
    const { save } = await import("@tauri-apps/plugin-dialog");
    const targetPath = await save({
      title:
        format === "skytune"
          ? "保存 Sky-Tune 琴谱 (.skytune)"
          : format === "txt"
            ? "导出 Sky Studio UTF-16LE 琴谱 (.txt)"
            : "导出 Sky Studio JSON 琴谱 (.json)",
      defaultPath: defaultFileName,
      filters: [
        format === "skytune"
          ? { name: "Sky-Tune Sheet (.skytune)", extensions: ["skytune"] }
          : format === "txt"
            ? { name: "Sky Studio UTF-16LE TXT", extensions: ["txt"] }
            : { name: "Sky Studio JSON", extensions: ["json"] },
      ],
    });
    if (!targetPath) return null;
    await tauriInvoke("write_sheet_file", {
      path: targetPath,
      content: contentText,
      utf16le: format === "txt",
    });
    const fileName = targetPath.split(/[\\/]/).pop() || defaultFileName;
    return { savedPath: targetPath, fileName };
  }

  // Browser preview download fallback
  const blob =
    format === "txt"
      ? new Blob([encodeUtf16LeWithBom(contentText)], { type: "text/plain;charset=utf-16le" })
      : format === "skytune"
        ? new Blob([contentText], { type: "text/plain;charset=utf-8" })
        : new Blob([contentText], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = defaultFileName;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { fileName: defaultFileName };
}

export async function readLocalAudioBuffer(path: string): Promise<ArrayBuffer> {
  if (!isTauriRuntime()) {
    throw new Error("readLocalAudioBuffer requires Tauri desktop runtime.");
  }
  return tauriInvoke<ArrayBuffer>("read_audio_bytes", { path });
}

export async function pickSheetFiles(): Promise<PickedSheetFile[]> {
  if (isTauriRuntime()) {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const selected = await open({
      multiple: true,
      title: "打开光遇琴谱 (.skytune / Sky Studio JSON / TXT)",
      filters: [{ name: "Sky Sheet", extensions: ["skytune", "json", "txt", "skysheet"] }],
    });
    if (!selected) return [];
    const paths = Array.isArray(selected) ? selected : [selected];
    return paths.map((p) => ({
      name: p.split(/[\\/]/).pop() || "sheet.skytune",
      path: p,
    }));
  }

  return pickBrowserFiles(".skytune,.json,.txt,.skysheet", async (file) => {
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    return { name: file.name, bytes, text: decodeSheetBytes(bytes) };
  });
}

export async function pickSheetFile(): Promise<{ name: string; text: string; path?: string } | null> {
  const picked = await pickSheetFiles();
  const first = picked[0];
  if (!first) return null;
  if (first.path && !first.text) {
    const text = await readLocalSheetText(first.path);
    return { name: first.name, text, path: first.path };
  }
  return { name: first.name, text: first.text ?? "", path: first.path };
}

export async function pickAudioFile(): Promise<{ name: string; buffer: ArrayBuffer; path?: string } | null> {
  if (isTauriRuntime()) {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const selected = await open({
      multiple: false,
      title: "加载原曲音频对照 (MP3 / WAV / FLAC / OGG / M4A)",
      filters: [{ name: "Audio", extensions: ["mp3", "wav", "flac", "ogg", "m4a"] }],
    });
    if (!selected || Array.isArray(selected)) return null;
    const buffer = await readLocalAudioBuffer(selected);
    const name = selected.split(/[\\/]/).pop() || "audio.mp3";
    return { name, buffer, path: selected };
  }

  return pickBrowserFile("audio/*,.mp3,.wav,.flac,.ogg,.m4a", async (file) => {
    return { name: file.name, buffer: await file.arrayBuffer() };
  });
}

const BROWSER_THEMES_STORAGE_KEY = "skytune.importedThemes.v1";

function readBrowserThemeMap(): Record<string, string> {
  try {
    if (typeof window === "undefined" || !window.localStorage) return {};
    const raw = window.localStorage.getItem(BROWSER_THEMES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function writeBrowserThemeMap(map: Record<string, string>): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(BROWSER_THEMES_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors in browser preview mode
  }
}

export async function pickThemePackFile(): Promise<{ name: string; text: string } | null> {
  if (isTauriRuntime()) {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const selected = await open({
      multiple: false,
      title: "导入演奏主题包 (.skytune-theme.json / .json)",
      filters: [{ name: "Sky-Tune Theme Pack", extensions: ["json"] }],
    });
    if (!selected || Array.isArray(selected)) return null;
    const text = await tauriInvoke<string>("read_theme_file", { path: selected });
    const name = selected.split(/[\\/]/).pop() || "theme.json";
    return { name, text };
  }

  return pickBrowserFile(".json,.skytune-theme.json", async (file) => {
    return { name: file.name, text: await file.text() };
  });
}

export async function listInstalledThemesRaw(): Promise<string[]> {
  if (isTauriRuntime()) {
    try {
      return await tauriInvoke<string[]>("list_installed_themes");
    } catch (err) {
      console.warn("list_installed_themes failed:", err);
      return [];
    }
  }
  return Object.values(readBrowserThemeMap());
}

export async function saveInstalledThemeRaw(id: string, content: string): Promise<void> {
  if (isTauriRuntime()) {
    await tauriInvoke("save_installed_theme", { id, content });
    return;
  }
  const map = readBrowserThemeMap();
  map[id] = content;
  writeBrowserThemeMap(map);
}

export async function deleteInstalledThemeRaw(id: string): Promise<void> {
  if (isTauriRuntime()) {
    await tauriInvoke("delete_installed_theme", { id });
    return;
  }
  const map = readBrowserThemeMap();
  delete map[id];
  writeBrowserThemeMap(map);
}

export async function setAlwaysOnTop(enabled: boolean): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  try {
    await tauriInvoke("set_always_on_top", { enabled });
    return true;
  } catch (err) {
    console.warn("set_always_on_top failed:", err);
    return false;
  }
}

export async function minimizeWindow(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow().minimize();
  } catch (err) {
    console.warn("minimizeWindow failed:", err);
  }
}

export async function toggleMaximizeWindow(): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  try {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    const win = getCurrentWindow();
    await win.toggleMaximize();
    return await win.isMaximized();
  } catch (err) {
    console.warn("toggleMaximizeWindow failed:", err);
    return false;
  }
}

export async function isWindowMaximized(): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  try {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    return await getCurrentWindow().isMaximized();
  } catch {
    return false;
  }
}

export async function closeWindow(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow().close();
  } catch (err) {
    console.warn("closeWindow failed:", err);
  }
}

export async function startWindowDragging(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow().startDragging();
  } catch (err) {
    console.warn("startWindowDragging failed:", err);
  }
}

export async function subscribeWindowResized(onResize: () => void): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  try {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    return await getCurrentWindow().onResized(() => onResize());
  } catch {
    return () => {};
  }
}

export async function listPcWindows(): Promise<PcWindowInfo[]> {
  if (!isTauriRuntime()) return [];
  try {
    return await tauriInvoke<PcWindowInfo[]>("list_pc_windows");
  } catch (err) {
    console.warn("list_pc_windows failed:", err);
    return [];
  }
}

export async function getPrivilegeStatus(): Promise<PrivilegeStatus> {
  if (!isTauriRuntime()) return { selfElevated: false };
  try {
    return await tauriInvoke<PrivilegeStatus>("get_privilege_status");
  } catch {
    return { selfElevated: false };
  }
}

export async function relaunchAsAdmin(): Promise<void> {
  if (!isTauriRuntime()) {
    throw new Error("仅 Tauri 桌面端支持 UAC 提权重启。");
  }
  await tauriInvoke("relaunch_as_admin");
}

export async function autoplayTestKey(req: TestKeyRequest): Promise<TestKeyResult> {
  if (!isTauriRuntime()) {
    throw new Error("请通过 Tauri 桌面端运行键盘模拟测试。");
  }
  return tauriInvoke<TestKeyResult>("autoplay_test_key", { req });
}

export async function autoplayStart(req: AutoPlayStartRequest): Promise<AutoPlayStatePayload> {
  if (!isTauriRuntime()) {
    throw new Error("请通过 Tauri 桌面端运行自动弹奏。");
  }
  return tauriInvoke<AutoPlayStatePayload>("autoplay_start", { req });
}

export async function autoplayPause(paused: boolean): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  return tauriInvoke<boolean>("autoplay_pause", { paused });
}

export async function autoplayStop(): Promise<void> {
  if (!isTauriRuntime()) return;
  await tauriInvoke("autoplay_stop");
}

export async function autoplaySetSpeed(speed: number): Promise<void> {
  if (!isTauriRuntime()) return;
  await tauriInvoke("autoplay_set_speed", { speed });
}

export async function autoplayStatus(): Promise<AutoPlayStatePayload | null> {
  if (!isTauriRuntime()) return null;
  try {
    return await tauriInvoke<AutoPlayStatePayload>("autoplay_status");
  } catch {
    return null;
  }
}

export async function subscribeAutoPlayEvents(
  onState: (payload: AutoPlayStatePayload) => void,
  onNote: (evt: AutoPlayNoteEvent) => void
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  const { listen } = await import("@tauri-apps/api/event");
  const unlistenState = await listen<AutoPlayStatePayload>("autoplay:state", (e) => onState(e.payload));
  const unlistenNote = await listen<AutoPlayNoteEvent>("autoplay:note", (e) => onNote(e.payload));
  return () => {
    unlistenState();
    unlistenNote();
  };
}

function pickBrowserFiles<T>(accept: string, reader: (file: File) => Promise<T>): Promise<T[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.multiple = true;
    input.onchange = async () => {
      const files = Array.from(input.files ?? []);
      if (files.length === 0) {
        resolve([]);
        return;
      }
      const results: T[] = [];
      for (const file of files) {
        try {
          results.push(await reader(file));
        } catch (err) {
          console.error(err);
        }
      }
      resolve(results);
    };
    input.click();
  });
}

function pickBrowserFile<T>(accept: string, reader: (file: File) => Promise<T>): Promise<T | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) {
        resolve(null);
        return;
      }
      try {
        resolve(await reader(file));
      } catch (err) {
        console.error(err);
        resolve(null);
      }
    };
    input.click();
  });
}
