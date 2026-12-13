/**
 * Sky: Children of the Light (光遇) 15-key music theory constants and helpers.
 */

export const SKY_MAJOR_OFFSETS = [
  0, 2, 4, 5, 7,
  9, 11, 12, 14, 16,
  17, 19, 21, 23, 24,
] as const;

export const PITCH_LEVEL_NAMES = [
  "C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B",
] as const;

export const PITCH_LEVEL_LABELS_CN = [
  "C 大调", "Db / C# 大调", "D 大调", "Eb / D# 大调",
  "E 大调", "F 大调", "Gb / F# 大调", "G 大调",
  "Ab / G# 大调", "A 大调", "Bb / A# 大调", "B 大调",
] as const;

export const SKY_ABC_LABELS = [
  "A1", "A2", "A3", "A4", "A5",
  "B1", "B2", "B3", "B4", "B5",
  "C1", "C2", "C3", "C4", "C5",
] as const;

export const SKY_JIANPU_LABELS = [
  "1", "2", "3", "4", "5",
  "6", "7", "1'", "2'", "3'",
  "4'", "5'", "6'", "7'", "1''",
] as const;

export const SKY_PC_KEYS_YUIOP = [
  "y", "u", "i", "o", "p",
  "h", "j", "k", "l", ";",
  "n", "m", ",", ".", "/",
] as const;

export const SKY_PC_KEYS_QWERT = [
  "q", "w", "e", "r", "t",
  "a", "s", "d", "f", "g",
  "z", "x", "c", "v", "b",
] as const;

export const SKY_PC_KEYS_12345 = [
  "1", "2", "3", "4", "5",
  "q", "w", "e", "r", "t",
  "a", "s", "d", "f", "g",
] as const;

export type PcKeyLayout = "yuiop" | "qwert" | "12345";
export type NotationMode = "jianpu" | "abc" | "yuiop" | "qwert" | "12345";

export type PianoVoicing = "neutral" | "soft";

export type KeyShape = "diamond-square" | "circle" | "diamond";

/** Authentic Sky 3x5 visual emblem per key: root (0,7,14) = diamond-square, alternating circle/diamond */
export const SKY_KEY_SHAPES: readonly KeyShape[] = [
  "diamond-square", "circle", "diamond", "circle", "diamond",
  "circle", "diamond", "diamond-square", "circle", "diamond",
  "circle", "diamond", "circle", "diamond", "diamond-square",
];

export function isTonicKey(keyIdx: number): boolean {
  return keyIdx === 0 || keyIdx === 7 || keyIdx === 14;
}

export function skyKeyToMidi(keyIdx: number, pitchLevel: number, baseOctaveMidi?: number): number {
  const clamped = Math.max(0, Math.min(14, Math.round(keyIdx)));
  const pl = ((pitchLevel % 12) + 12) % 12;
  // Center all 12 keys in warm piano sweet spot: C..Gb at C4 (60), G..B at G3..B3 (48+pl)
  const base = baseOctaveMidi !== undefined ? baseOctaveMidi : pl <= 6 ? 60 : 48;
  return base + pl + SKY_MAJOR_OFFSETS[clamped];
}

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

const NOTE_NAMES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];

export function skyKeyToNoteName(keyIdx: number, pitchLevel: number): string {
  const midi = skyKeyToMidi(keyIdx, pitchLevel);
  const name = NOTE_NAMES[midi % 12];
  const oct = Math.floor(midi / 12) - 1;
  return `${name}${oct}`;
}

export function getKeyLabel(keyIdx: number, mode: NotationMode): string {
  switch (mode) {
    case "abc":
      return SKY_ABC_LABELS[keyIdx] ?? "";
    case "yuiop":
      return (SKY_PC_KEYS_YUIOP[keyIdx] ?? "").toUpperCase();
    case "qwert":
      return (SKY_PC_KEYS_QWERT[keyIdx] ?? "").toUpperCase();
    case "12345":
      return (SKY_PC_KEYS_12345[keyIdx] ?? "").toUpperCase();
    case "jianpu":
    default:
      return SKY_JIANPU_LABELS[keyIdx] ?? "";
  }
}

export function getPcKeysForLayout(layout: PcKeyLayout): readonly string[] {
  if (layout === "qwert") return SKY_PC_KEYS_QWERT;
  if (layout === "12345") return SKY_PC_KEYS_12345;
  return SKY_PC_KEYS_YUIOP;
}

export function pcKeyEventToSkyIndex(key: string, layout: PcKeyLayout = "yuiop"): number {
  const k = key.toLowerCase();
  return getPcKeysForLayout(layout).indexOf(k);
}

export function formatTimeMs(ms: number, showTenths = true): string {
  const safe = Math.max(0, ms);
  const totalSec = Math.floor(safe / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const tenths = Math.floor((safe % 1000) / 100);
  const base = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  return showTenths ? `${base}.${tenths}` : base;
}
