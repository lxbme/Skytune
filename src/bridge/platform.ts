/**
 * Platform abstraction layer: seamlessly runs inside Tauri v2 Desktop (native FS, Win32 HWND detection,
 * always-on-top window, Win32 keyboard simulation auto-play) AND gracefully falls back to Browser APIs during `bun dev`.
 */

import { decodeSheetBytes, encodeUtf16LeWithBom } from "@/core/sheetParser";
import { PcKeyLayout } from "@/core/skyTheory";

export interface DiscoveredSheetItem {
  id: string;
  name: string;
  category: string;
  sheetPath: string;
  pairedAudioPath?: string | null;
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

export async function pickSheetFile(): Promise<{ name: string; text: string; path?: string } | null> {
  if (isTauriRuntime()) {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const selected = await open({
      multiple: false,
      title: "打开光遇琴谱 (.skytune / Sky Studio JSON / TXT)",
      filters: [{ name: "Sky Sheet", extensions: ["skytune", "json", "txt", "skysheet"] }],
    });
    if (!selected || Array.isArray(selected)) return null;
    const text = await readLocalSheetText(selected);
    const name = selected.split(/[\\/]/).pop() || "sheet.skytune";
    return { name, text, path: selected };
  }

  return pickBrowserFile(".skytune,.json,.txt,.skysheet", async (file) => {
    const buf = await file.arrayBuffer();
    return { name: file.name, text: decodeSheetBytes(new Uint8Array(buf)) };
  });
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
