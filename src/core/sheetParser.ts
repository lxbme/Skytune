/**
 * Unified internal SheetDocument model (designed for Phase 1 preview AND Phase 2 editing/autoplay)
 * + lossless Sky Studio / Sky Music Nightly JSON (.json & UTF-16LE .txt) parser & serializer.
 */

import { isSkytuneText, parseSkytune, serializeSkytune } from "./skytuneFormat";
import { PITCH_LEVEL_NAMES } from "./skyTheory";

export { isSkytuneText, parseSkytune, serializeSkytune };
export { SkytuneParseError } from "./skytuneFormat";

export interface SheetNote {
  /** Stable unique ID for Phase 2 selection, drag-editing, and Undo/Redo */
  id: string;
  /** Onset timestamp in milliseconds */
  time: number;
  /** Sky 15-key index (0..14) */
  keyIdx: number;
  /** Instrument layer (1 = melody/primary, 2 = accompaniment, 3 = extra) */
  layer: 1 | 2 | 3;
  /** Optional visual duration hint (ms) */
  durationMs?: number;
}

export interface SheetSection {
  startSec: number;
  endSec: number;
  label: string;
}

export interface SheetDocument {
  name: string;
  author: string;
  transcribedBy: string;
  bpm: number;
  bitsPerPage: number;
  pitchLevel: number;
  durationMs: number;
  notes: SheetNote[];
  sections: SheetSection[];
  sourcePath?: string;
  timeSignature?: string;
  instrument?: string;
  sourceFormat?: "skytune" | "sky_studio_json";
}

const KEY_RE = /(?:(\d+))?Key(\d+)/i;

export function parseSkyKeyString(keyStr: string): { layer: 1 | 2 | 3; keyIdx: number } | null {
  const m = KEY_RE.exec(String(keyStr));
  if (!m) return null;
  const rawLayer = m[1] ? parseInt(m[1], 10) : 1;
  const keyIdx = parseInt(m[2], 10);
  if (Number.isNaN(keyIdx) || keyIdx < 0 || keyIdx > 14) return null;
  const layer = (rawLayer <= 1 ? 1 : rawLayer === 2 ? 2 : 3) as 1 | 2 | 3;
  return { layer, keyIdx };
}

/**
 * Decode raw bytes (supports UTF-16LE/BE Sky Studio `.txt` files as well as standard UTF-8 `.json`).
 */
export function decodeSheetBytes(bytes: Uint8Array): string {
  if (bytes.length >= 2) {
    // UTF-16 LE BOM
    if (bytes[0] === 0xff && bytes[1] === 0xfe) {
      return new TextDecoder("utf-16le").decode(bytes);
    }
    // UTF-16 BE BOM
    if (bytes[0] === 0xfe && bytes[1] === 0xff) {
      return new TextDecoder("utf-16be").decode(bytes);
    }
    // Heuristic: BOM-less UTF-16LE JSON starts with '[' 0x00 or '{' 0x00
    if ((bytes[0] === 0x5b || bytes[0] === 0x7b) && bytes[1] === 0x00) {
      return new TextDecoder("utf-16le").decode(bytes);
    }
  }
  return new TextDecoder("utf-8").decode(bytes);
}

/**
 * Parse either `.skytune` v1 DSL or Sky Studio / Sky Music Nightly JSON text into a normalized SheetDocument.
 */
export function parseSkyStudioText(text: string, fallbackName = "Untitled", sourcePath?: string): SheetDocument {
  const trimmed = text.replace(/^\uFEFF/, "").trim();
  if (sourcePath?.toLowerCase().endsWith(".skytune") || isSkytuneText(trimmed)) {
    return parseSkytune(trimmed, fallbackName, sourcePath).document;
  }
  const parsed = JSON.parse(trimmed);
  const song = Array.isArray(parsed) ? parsed[0] : parsed;
  if (!song || typeof song !== "object") {
    throw new Error("无效的 Sky Studio JSON 格式：缺少乐谱对象。");
  }

  const rawNotes: unknown[] = Array.isArray(song.songNotes) ? song.songNotes : [];
  const notes: SheetNote[] = [];

  for (let i = 0; i < rawNotes.length; i++) {
    const item = rawNotes[i] as Record<string, unknown>;
    if (!item || typeof item !== "object") continue;
    const parsedKey = parseSkyKeyString(String(item.key ?? ""));
    const rawTime = Number(item.time);
    if (!parsedKey || !Number.isFinite(rawTime) || rawTime < 0) continue;

    notes.push({
      id: `n_${i}_${Math.round(rawTime)}_${parsedKey.keyIdx}`,
      time: Math.round(rawTime),
      keyIdx: parsedKey.keyIdx,
      layer: parsedKey.layer,
    });
  }

  notes.sort((a, b) => a.time - b.time || a.keyIdx - b.keyIdx);

  const pitchLevel = ((Number(song.pitchLevel ?? 0) || 0) % 12 + 12) % 12;
  const bpm = Math.max(30, Math.min(300, Math.round(Number(song.bpm ?? 120) || 120)));
  const lastNoteMs = notes.length > 0 ? notes[notes.length - 1].time : 0;
  const durationMs = Math.max(3000, lastNoteMs + 2200);

  return {
    name: String(song.name || fallbackName),
    author: String(song.author || "sky-tune"),
    transcribedBy: String(song.transcribedBy || "sky-tune"),
    bpm,
    bitsPerPage: Number(song.bitsPerPage ?? 16) || 16,
    pitchLevel,
    durationMs,
    notes,
    sections: [],
    sourcePath,
    timeSignature: "4/4",
    sourceFormat: "sky_studio_json",
  };
}

/**
 * Serialize SheetDocument back into standard Sky Studio JSON array format (used by Phase 2 export).
 */
export function serializeSkyStudioJson(doc: SheetDocument, pitchLevelOverride?: number): string {
  const pl = pitchLevelOverride !== undefined ? ((pitchLevelOverride % 12) + 12) % 12 : doc.pitchLevel;
  const sorted = [...doc.notes].sort((a, b) => a.time - b.time || a.keyIdx - b.keyIdx);
  const payload = [
    {
      name: doc.name,
      author: doc.author,
      transcribedBy: doc.transcribedBy,
      isComposed: true,
      bpm: doc.bpm,
      bitsPerPage: doc.bitsPerPage,
      pitchLevel: pl,
      isEncrypted: false,
      songNotes: sorted.map((n) => ({
        time: Math.round(n.time),
        key: `${n.layer}Key${n.keyIdx}`,
      })),
    },
  ];
  return JSON.stringify(payload, null, 2);
}

export function getSheetSummaryLabel(doc: SheetDocument, activePitchLevel: number): string {
  const keyName = PITCH_LEVEL_NAMES[((activePitchLevel % 12) + 12) % 12];
  return `${keyName} 大调 (p${activePitchLevel}) · ${doc.bpm} BPM · ${doc.notes.length} 音符`;
}

export function computeSheetDurationMs(notes: SheetNote[], bpm = 120): number {
  const lastNoteMs = notes.length > 0 ? notes[notes.length - 1].time : 0;
  const minEightBars = Math.round((60000 / Math.max(30, bpm)) * 16);
  return Math.max(minEightBars, lastNoteMs + 2200);
}

export function createEmptySheet(name = "新建琴谱", bpm = 120, pitchLevel = 0): SheetDocument {
  return {
    name,
    author: "Sky-Tune Studio",
    transcribedBy: "Sky-Tune Studio",
    bpm,
    bitsPerPage: 16,
    pitchLevel,
    durationMs: computeSheetDurationMs([], bpm),
    notes: [],
    sections: [],
  };
}

/**
 * Encode UTF-8 string into UTF-16LE bytes with BOM (0xFF 0xFE) for Sky Studio mobile `.txt` import.
 */
export function encodeUtf16LeWithBom(text: string): Uint8Array<ArrayBuffer> {
  const buf = new ArrayBuffer(2 + text.length * 2);
  const out = new Uint8Array(buf);
  out[0] = 0xff;
  out[1] = 0xfe;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    out[2 + i * 2] = code & 0xff;
    out[2 + i * 2 + 1] = code >> 8;
  }
  return out;
}
