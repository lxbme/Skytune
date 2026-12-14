/**
 * `.skytune` v1 compact symbolic music sheet parser, validator, integrator, and serializer.
 *
 * Specification: `docs/skytune-format-v1.md`
 * Designed to be 100% millisecond-identical to `src/skytune/skytune_format.py`.
 */

import type { SheetDocument, SheetNote, SheetSection } from "./sheetParser";
import { PITCH_LEVEL_NAMES, SKY_ABC_LABELS } from "./skyTheory";

export const SKYTUNE_FORMAT_MAJOR = 1;
const INTEGRATION_STEP_BEATS = 0.0625; // 1/16 quarter-note beat

const ABC_TO_KEY_IDX: Record<string, number> = Object.fromEntries(
  SKY_ABC_LABELS.map((label, idx) => [label, idx])
);

const KEY_NAME_TO_PL: Record<string, number> = {
  C: 0,
  DB: 1, "C#": 1,
  D: 2,
  EB: 3, "D#": 3,
  E: 4,
  F: 5,
  GB: 6, "F#": 6,
  G: 7,
  AB: 8, "G#": 8,
  A: 9,
  BB: 10, "A#": 10,
  B: 11,
};

const VALID_TIME_DENS = new Set([1, 2, 4, 8, 16]);
const VALID_UNIT_DENS = new Set([1, 2, 4, 8, 16, 32]);

const PITCH_HINTS: Record<string, string> = {
  A6: "degree 6 is B1",
  A7: "degree 7 is B2",
  B6: "degree 4' is C1",
  B7: "degree 5' is C2",
  C6: "highest Sky key is C5 (1'')",
};

export type SkytuneErrorCode =
  | "E_FORMAT_VERSION"
  | "E_INVALID_HEADER"
  | "E_INVALID_PITCH"
  | "E_BAR_BEAT_MISMATCH"
  | "E_BLOCK_BAR_MISMATCH"
  | "E_SYNTAX";

export class SkytuneParseError extends Error {
  readonly code: SkytuneErrorCode;
  readonly line: number;
  readonly bar?: number;
  readonly layer?: number;
  readonly detail: string;

  constructor(
    code: SkytuneErrorCode,
    message: string,
    opts?: { line?: number; bar?: number; layer?: number }
  ) {
    const line = opts?.line ?? 0;
    const bar = opts?.bar;
    const layer = opts?.layer;
    const loc: string[] = [];
    if (line > 0) loc.push(`Line ${line}`);
    if (bar !== undefined) loc.push(`Bar ${bar}`);
    if (layer !== undefined) loc.push(`@${layer}`);
    const prefix = loc.join(", ");
    super(prefix ? `[${code}] ${prefix}: ${message}` : `[${code}] ${message}`);
    this.name = "SkytuneParseError";
    this.code = code;
    this.line = line;
    this.bar = bar;
    this.layer = layer;
    this.detail = message;
  }
}

export interface SkytuneWarning {
  line: number;
  bar?: number;
  layer?: number;
  message: string;
}

export interface SkytuneHeader {
  format: string;
  title: string;
  author: string;
  transcribedBy: string;
  keyName: string;
  pitchLevel: number;
  bpm: number;
  timeNum: number;
  timeDen: number;
  unitNum: number;
  unitDen: number;
  strum: number;
  instrument: string;
  extra: Record<string, string>;
}

export interface SkytuneParseResult {
  document: SheetDocument;
  header: SkytuneHeader;
  warnings: SkytuneWarning[];
  usedRaw: boolean;
  totalBars: number;
}

export function roundHalfUp(x: number): number {
  return Math.floor(x + 0.5);
}

export function keyIdxToAbc(keyIdx: number): string {
  const clamped = Math.max(0, Math.min(14, Math.round(keyIdx)));
  return SKY_ABC_LABELS[clamped];
}

export function parseAbcPitch(
  token: string,
  loc?: { line?: number; bar?: number; layer?: number }
): number {
  const upper = token.toUpperCase();
  const idx = ABC_TO_KEY_IDX[upper];
  if (idx !== undefined) return idx;

  let extra = "";
  if (PITCH_HINTS[upper]) {
    extra = `; ${PITCH_HINTS[upper]}`;
  } else if (/[#b♯♭]/.test(token)) {
    extra = "; Sky 15-key is diatonic A1..C5 only (no #/b accidentals)";
  } else if (/^[1-7]['’,]*$/.test(token)) {
    extra = "; .skytune uses A1..C5 (A1-A5=1-5, B1-B5=6,7,1',2',3', C1-C5=4',5',6',7',1'')";
  }
  throw new SkytuneParseError(
    "E_INVALID_PITCH",
    `invalid key "${token}" (Sky 15-key uses A1..A5, B1..B5, C1..C5${extra})`,
    loc
  );
}

export function isSkytuneText(text: string): boolean {
  const cleaned = text.replace(/^\uFEFF/, "").trimStart();
  if (!cleaned.startsWith("---")) return false;
  const firstLines = cleaned.split(/\r?\n/, 15);
  return firstLines.some((ln) => /^\s*format\s*:\s*skytune\//i.test(ln));
}

function parseKeyField(raw: string, line: number): { pitchLevel: number; keyName: string } {
  const s = raw.trim();
  if (/^\d+$/.test(s)) {
    const pl = parseInt(s, 10);
    if (pl >= 0 && pl <= 11) {
      return { pitchLevel: pl, keyName: PITCH_LEVEL_NAMES[pl] };
    }
    throw new SkytuneParseError(
      "E_INVALID_HEADER",
      `key pitchLevel "${s}" out of range (expected 0..11)`,
      { line }
    );
  }
  const pl = KEY_NAME_TO_PL[s.toUpperCase()];
  if (pl === undefined) {
    throw new SkytuneParseError(
      "E_INVALID_HEADER",
      `invalid key "${s}" (expected C, Db, D, Eb, E, F, Gb, G, Ab, A, Bb, B, or 0..11)`,
      { line }
    );
  }
  return { pitchLevel: pl, keyName: PITCH_LEVEL_NAMES[pl] };
}

function parseFraction(
  raw: string,
  validDens: Set<number>,
  fieldName: string,
  line: number
): [number, number] {
  const m = /^(\d+)\s*\/\s*(\d+)$/.exec(raw.trim());
  if (!m) {
    throw new SkytuneParseError(
      "E_INVALID_HEADER",
      `invalid ${fieldName} "${raw}" (expected <num>/<den>, e.g. 4/4 or 1/4)`,
      { line }
    );
  }
  const num = parseInt(m[1], 10);
  const den = parseInt(m[2], 10);
  if (num < 1 || num > 32 || !validDens.has(den)) {
    throw new SkytuneParseError(
      "E_INVALID_HEADER",
      `invalid ${fieldName} "${raw}" (num must be 1..32 and den in [${Array.from(validDens).join(", ")}])`,
      { line }
    );
  }
  return [num, den];
}

function computeUnitsPerBar(
  timeNum: number,
  timeDen: number,
  unitNum: number,
  unitDen: number,
  line: number
): number {
  const barBeats = timeNum * (4 / timeDen);
  const unitBeats = (unitNum / unitDen) * 4;
  const ratio = barBeats / unitBeats;
  const rounded = Math.round(ratio);
  if (rounded < 1 || Math.abs(ratio - rounded) > 1e-6) {
    throw new SkytuneParseError(
      "E_INVALID_HEADER",
      `time ${timeNum}/${timeDen} (${barBeats} beats) is not divisible by unit ${unitNum}/${unitDen} (${unitBeats} beats); try adjusting unit`,
      { line }
    );
  }
  return rounded;
}

function stripCommentOutsideQuotes(line: string): string {
  let quote: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === "#") {
      return line.slice(0, i);
    }
  }
  return line;
}

function stripBodyComment(line: string): string {
  const idx = line.indexOf("#");
  return idx === -1 ? line : line.slice(0, idx);
}

// ---------------------------------------------------------------------------
// Internal AST & Tempo Integrator
// ---------------------------------------------------------------------------

type BarAstItem =
  | { kind: "rest" }
  | { kind: "hold" }
  | { kind: "group"; items: BarAstItem[] }
  | { kind: "note"; keyIdx: number; durUnits: number | null; offsetMs: number }
  | {
      kind: "chord";
      members: Array<{ keyIdx: number; durUnits: number | null; offsetMs: number }>;
      strumMs: number | null;
      durUnits: number | null;
      offsetMs: number;
    };

interface GridNoteEvent {
  onsetBeat: number;
  durationBeats: number;
  keyIdx: number;
  layer: 1 | 2 | 3;
  offsetMs: number;
  strumOffsetMs: number;
  explicitDur: boolean;
}

interface RitRange {
  sBeat: number;
  eBeat: number | null;
  endRatio: number;
  anchorBpmBeat: number;
}

function parseModifiers(
  suffix: string,
  loc: { line: number; bar?: number; layer?: number }
): { durUnits: number | null; offsetMs: number } {
  if (!suffix) return { durUnits: null, offsetMs: 0 };
  let durUnits: number | null = null;
  let offsetMs = 0;
  let pos = 0;
  while (pos < suffix.length) {
    const ch = suffix[pos];
    if (ch === ":") {
      if (durUnits !== null) {
        throw new SkytuneParseError("E_SYNTAX", `duplicate duration modifier in "${suffix}"`, loc);
      }
      const m = /^:(\d+(?:\.\d+)?)/.exec(suffix.slice(pos));
      if (!m) {
        throw new SkytuneParseError("E_SYNTAX", `invalid duration modifier in "${suffix}"`, loc);
      }
      const val = parseFloat(m[1]);
      if (val <= 0) {
        throw new SkytuneParseError("E_SYNTAX", `duration modifier must be > 0, got ${val}`, loc);
      }
      durUnits = val;
      pos += m[0].length;
    } else if (ch === "@") {
      if (offsetMs !== 0) {
        throw new SkytuneParseError("E_SYNTAX", `duplicate offset modifier in "${suffix}"`, loc);
      }
      const m = /^@([+-]\d+)/.exec(suffix.slice(pos));
      if (!m) {
        throw new SkytuneParseError(
          "E_SYNTAX",
          `invalid offset modifier in "${suffix}" (expected @+N or @-N ms)`,
          loc
        );
      }
      offsetMs = parseInt(m[1], 10);
      pos += m[0].length;
    } else {
      throw new SkytuneParseError(
        "E_SYNTAX",
        `unexpected modifier syntax "${suffix.slice(pos)}"`,
        loc
      );
    }
  }
  return { durUnits, offsetMs };
}

function parseNoteAtomStr(
  atom: string,
  loc: { line: number; bar: number; layer: number }
): { keyIdx: number; durUnits: number | null; offsetMs: number } {
  let splitIdx = atom.length;
  for (const sep of [":", "@"]) {
    const p = atom.indexOf(sep);
    if (p !== -1 && p < splitIdx) splitIdx = p;
  }
  const pitchPart = atom.slice(0, splitIdx);
  const modPart = atom.slice(splitIdx);
  const keyIdx = parseAbcPitch(pitchPart, loc);
  const { durUnits, offsetMs } = parseModifiers(modPart, loc);
  return { keyIdx, durUnits, offsetMs };
}

function parseBarItems(
  barText: string,
  defaultStrum: number,
  loc: { line: number; bar: number; layer: number }
): BarAstItem[] {
  const s = barText.trim();
  const n = s.length;
  let pos = 0;

  const isWs = (ch: string) => ch === " " || ch === "\t" || ch === "\r" || ch === "\n";
  const skipWs = () => {
    while (pos < n && isWs(s[pos])) pos++;
  };

  const readAttachedModifiers = () => {
    const start = pos;
    while (pos < n && !isWs(s[pos]) && !"()[]".includes(s[pos])) pos++;
    if (pos === start) return { durUnits: null, offsetMs: 0 };
    return parseModifiers(s.slice(start, pos), loc);
  };

  const parseChord = (strumMs: number | null): BarAstItem => {
    pos++; // consume '['
    const members: Array<{ keyIdx: number; durUnits: number | null; offsetMs: number }> = [];
    while (true) {
      skipWs();
      if (pos >= n) {
        throw new SkytuneParseError("E_SYNTAX", 'unclosed chord "["', loc);
      }
      if (s[pos] === "]") {
        pos++;
        break;
      }
      if ("()[~".includes(s[pos])) {
        throw new SkytuneParseError("E_SYNTAX", `unexpected "${s[pos]}" inside chord "[...]"`, loc);
      }
      const start = pos;
      while (pos < n && !isWs(s[pos]) && !"()[]".includes(s[pos])) pos++;
      members.push(parseNoteAtomStr(s.slice(start, pos), loc));
    }
    if (members.length === 0) {
      throw new SkytuneParseError("E_SYNTAX", 'empty chord "[]"', loc);
    }
    const { durUnits, offsetMs } = readAttachedModifiers();
    return { kind: "chord", members, strumMs, durUnits, offsetMs };
  };

  const parseItems = (stopChar: string | null): BarAstItem[] => {
    const items: BarAstItem[] = [];
    while (true) {
      skipWs();
      if (pos >= n) {
        if (stopChar !== null) {
          throw new SkytuneParseError("E_SYNTAX", 'unclosed subdivision group "("', loc);
        }
        break;
      }
      const ch = s[pos];
      if (stopChar !== null && ch === stopChar) {
        pos++;
        break;
      }
      if (ch === ")") throw new SkytuneParseError("E_SYNTAX", 'unexpected ")"', loc);
      if (ch === "]") throw new SkytuneParseError("E_SYNTAX", 'unexpected "]"', loc);
      if (ch === "(") {
        pos++;
        const children = parseItems(")");
        if (children.length === 0) {
          throw new SkytuneParseError("E_SYNTAX", 'empty subdivision group "()"', loc);
        }
        items.push({ kind: "group", items: children });
      } else if (ch === "[") {
        items.push(parseChord(null));
      } else if (ch === "~") {
        const m = /^~(\d+)?\[/.exec(s.slice(pos));
        if (!m) {
          throw new SkytuneParseError(
            "E_SYNTAX",
            "invalid strum syntax (expected ~[...] or ~<ms>[...])",
            loc
          );
        }
        const strumVal = m[1] !== undefined ? parseInt(m[1], 10) : defaultStrum;
        if (strumVal < 0 || strumVal > 100) {
          throw new SkytuneParseError(
            "E_SYNTAX",
            `strum interval ${strumVal}ms out of range (0..100)`,
            loc
          );
        }
        pos += m[0].length - 1; // at '['
        items.push(parseChord(strumVal));
      } else {
        const start = pos;
        while (pos < n && !isWs(s[pos]) && !"()[]".includes(s[pos])) pos++;
        const tok = s.slice(start, pos);
        if (tok === ".") {
          items.push({ kind: "rest" });
        } else if (tok === "-") {
          items.push({ kind: "hold" });
        } else {
          const atom = parseNoteAtomStr(tok, loc);
          items.push({ kind: "note", ...atom });
        }
      }
    }
    return items;
  };

  return parseItems(null);
}

function buildIntegrator(
  tempoPoints: Array<[number, number]>,
  ritRanges: RitRange[],
  maxBeat: number
): (absBeat: number) => number {
  const pts = [...tempoPoints].sort((a, b) => a[0] - b[0]);
  if (pts.length === 0 || pts[0][0] > 0) {
    pts.unshift([0, 120]);
  }

  const resolvedRits = ritRanges.map((r) => ({
    sBeat: r.sBeat,
    eBeat: Math.max(r.sBeat + 1e-6, r.eBeat !== null ? r.eBeat : Math.max(r.sBeat + 1, maxBeat)),
    endRatio: r.endRatio,
    anchorBeat: r.anchorBpmBeat,
  }));

  const instantBpm = (b: number): number => {
    let baseBpm = pts[0][1];
    let activeBpmBeat = pts[0][0];
    for (const [pBeat, pBpm] of pts) {
      if (pBeat <= b + 1e-9) {
        baseBpm = pBpm;
        activeBpmBeat = pBeat;
      } else {
        break;
      }
    }

    let mult = 1;
    for (const r of resolvedRits) {
      if (r.sBeat < activeBpmBeat - 1e-9 || r.anchorBeat < activeBpmBeat - 1e-9) {
        continue;
      }
      if (b >= r.sBeat) {
        if (b >= r.eBeat) {
          mult = Math.min(mult, r.endRatio);
        } else {
          const frac = (b - r.sBeat) / (r.eBeat - r.sBeat);
          const curve = 1 - (1 - r.endRatio) * (frac * frac);
          mult = Math.min(mult, curve);
        }
      }
    }
    return Math.max(20, Math.min(360, baseBpm * mult));
  };

  const step = INTEGRATION_STEP_BEATS;
  const nSteps = Math.ceil((maxBeat + 16) / step) + 1;
  const cumMs = new Float64Array(nSteps);
  for (let i = 1; i < nSteps; i++) {
    const midB = (i - 0.5) * step;
    cumMs[i] = cumMs[i - 1] + (step * 60000) / instantBpm(midB);
  }

  return (absBeat: number): number => {
    const b = Math.max(0, absBeat);
    const pos = b / step;
    const idx = Math.floor(pos);
    if (idx >= nSteps - 1) {
      const extra = b - (nSteps - 1) * step;
      return roundHalfUp(cumMs[nSteps - 1] + (extra * 60000) / instantBpm(b));
    }
    const frac = pos - idx;
    return roundHalfUp(cumMs[idx] + frac * (cumMs[idx + 1] - cumMs[idx]));
  };
}

function tokenizeRawLine(lineText: string, lineNo: number): string[] {
  const tokens: string[] = [];
  let buf = "";
  let inBracket = false;
  for (let i = 0; i < lineText.length; i++) {
    const ch = lineText[i];
    if (ch === "[") {
      if (inBracket) throw new SkytuneParseError("E_SYNTAX", 'nested "[" in @raw event', { line: lineNo });
      inBracket = true;
      buf += ch;
    } else if (ch === "]") {
      if (!inBracket) throw new SkytuneParseError("E_SYNTAX", 'unexpected "]" in @raw event', { line: lineNo });
      inBracket = false;
      buf += ch;
    } else if (/\s/.test(ch) && !inBracket) {
      if (buf) {
        tokens.push(buf);
        buf = "";
      }
    } else {
      buf += ch;
    }
  }
  if (inBracket) throw new SkytuneParseError("E_SYNTAX", 'unclosed "[" in @raw event', { line: lineNo });
  if (buf) tokens.push(buf);
  return tokens;
}

function parseRawNote(
  tok: string,
  lineNo: number
): { layer: 1 | 2 | 3; keyIdx: number; durationMs?: number } {
  const parts = tok.split(":");
  if (parts.length > 2) {
    throw new SkytuneParseError("E_SYNTAX", `invalid @raw note "${tok}"`, { line: lineNo });
  }
  const head = parts[0];
  let durationMs: number | undefined;
  if (parts.length === 2) {
    if (!/^\d+$/.test(parts[1]) || parseInt(parts[1], 10) < 1) {
      throw new SkytuneParseError("E_SYNTAX", `invalid @raw duration in "${tok}"`, { line: lineNo });
    }
    durationMs = parseInt(parts[1], 10);
  }
  let layer: 1 | 2 | 3 = 1;
  let pitchStr = head;
  if (head.length >= 2 && "123".includes(head[0]) && "ABC".includes(head[1].toUpperCase())) {
    layer = parseInt(head[0], 10) as 1 | 2 | 3;
    pitchStr = head.slice(1);
  }
  const keyIdx = parseAbcPitch(pitchStr, { line: lineNo, layer });
  return { layer, keyIdx, durationMs };
}

// ---------------------------------------------------------------------------
// Main Parser Entry Point
// ---------------------------------------------------------------------------

export function parseSkytune(
  text: string,
  fallbackTitle = "Untitled",
  sourcePath?: string
): SkytuneParseResult {
  const cleaned = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const lines = cleaned.split("\n");
  const totalLines = lines.length;

  let idx = 0;
  while (idx < totalLines) {
    if (stripBodyComment(lines[idx]).trim()) break;
    idx++;
  }
  if (idx >= totalLines || lines[idx].trim() !== "---") {
    throw new SkytuneParseError(
      "E_FORMAT_VERSION",
      'missing frontmatter header (expected leading "---" with "format: skytune/1")',
      { line: idx < totalLines ? idx + 1 : 1 }
    );
  }

  const headerStart = idx + 1;
  let headerEnd = -1;
  for (let j = headerStart; j < totalLines; j++) {
    if (lines[j].trim() === "---") {
      headerEnd = j;
      break;
    }
  }
  if (headerEnd === -1) {
    throw new SkytuneParseError("E_SYNTAX", 'unclosed frontmatter header (missing closing "---")', {
      line: headerStart,
    });
  }

  const header: SkytuneHeader = {
    format: `skytune/${SKYTUNE_FORMAT_MAJOR}`,
    title: fallbackTitle,
    author: "sky-tune",
    transcribedBy: "sky-tune",
    keyName: "C",
    pitchLevel: 0,
    bpm: 120,
    timeNum: 4,
    timeDen: 4,
    unitNum: 1,
    unitDen: 4,
    strum: 14,
    instrument: "piano",
    extra: {},
  };

  let seenFormat = false;
  let timeLine = headerStart;
  let unitLine = headerStart;

  for (let j = headerStart; j < headerEnd; j++) {
    const lineNo = j + 1;
    const rawLn = stripCommentOutsideQuotes(lines[j]).trim();
    if (!rawLn) continue;
    const colonIdx = rawLn.indexOf(":");
    if (colonIdx === -1) {
      throw new SkytuneParseError("E_INVALID_HEADER", `expected "key: value", got "${rawLn}"`, {
        line: lineNo,
      });
    }
    const kRaw = rawLn.slice(0, colonIdx).trim();
    const k = kRaw.toLowerCase();
    let v = rawLn.slice(colonIdx + 1).trim();
    if (v.length >= 2 && ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'")))) {
      v = v.slice(1, -1);
    }

    if (k === "format") {
      const mFmt = /^skytune\/(\d+)(?:\.\d+)?$/i.exec(v);
      if (!mFmt || parseInt(mFmt[1], 10) !== SKYTUNE_FORMAT_MAJOR) {
        throw new SkytuneParseError(
          "E_FORMAT_VERSION",
          `unsupported format "${v}", expected "skytune/${SKYTUNE_FORMAT_MAJOR}"`,
          { line: lineNo }
        );
      }
      header.format = `skytune/${SKYTUNE_FORMAT_MAJOR}`;
      seenFormat = true;
    } else if (k === "title") {
      header.title = v || fallbackTitle;
    } else if (k === "author") {
      header.author = v || "sky-tune";
    } else if (k === "transcribedby" || k === "transcribed_by") {
      header.transcribedBy = v || "sky-tune";
    } else if (k === "key") {
      const parsedKey = parseKeyField(v, lineNo);
      header.pitchLevel = parsedKey.pitchLevel;
      header.keyName = parsedKey.keyName;
    } else if (k === "bpm") {
      const bpmVal = Number(v);
      if (!Number.isFinite(bpmVal) || bpmVal < 20 || bpmVal > 360) {
        throw new SkytuneParseError("E_INVALID_HEADER", `invalid bpm "${v}" (expected 20..360)`, {
          line: lineNo,
        });
      }
      header.bpm = bpmVal;
    } else if (k === "time") {
      const [tn, td] = parseFraction(v, VALID_TIME_DENS, "time", lineNo);
      header.timeNum = tn;
      header.timeDen = td;
      timeLine = lineNo;
    } else if (k === "unit") {
      const [un, ud] = parseFraction(v, VALID_UNIT_DENS, "unit", lineNo);
      header.unitNum = un;
      header.unitDen = ud;
      unitLine = lineNo;
    } else if (k === "strum") {
      if (!/^\d+$/.test(v) || parseInt(v, 10) < 0 || parseInt(v, 10) > 100) {
        throw new SkytuneParseError("E_INVALID_HEADER", `invalid strum "${v}" (expected 0..100 ms)`, {
          line: lineNo,
        });
      }
      header.strum = parseInt(v, 10);
    } else if (k === "instrument") {
      header.instrument = v || "piano";
    } else {
      header.extra[kRaw] = v;
    }
  }

  if (!seenFormat) {
    throw new SkytuneParseError("E_FORMAT_VERSION", 'missing required header field "format: skytune/1"', {
      line: headerStart,
    });
  }

  let curTimeNum = header.timeNum;
  let curTimeDen = header.timeDen;
  let curUnitNum = header.unitNum;
  let curUnitDen = header.unitDen;
  let curUnitsPerBar = computeUnitsPerBar(
    curTimeNum,
    curTimeDen,
    curUnitNum,
    curUnitDen,
    Math.max(timeLine, unitLine)
  );
  let curStrum = header.strum;

  const warnings: SkytuneWarning[] = [];
  const gridEvents: GridNoteEvent[] = [];
  const rawNotes: SheetNote[] = [];

  const tempoPoints: Array<[number, number]> = [[0, header.bpm]];
  const ritRanges: RitRange[] = [];
  let lastBpmBeat = 0;

  const gridSections: Array<[number, string]> = [];
  const rawSections: Array<[number, string]> = [];

  let currentBar = 1;
  let currentAbsBeat = 0;
  const extendable: Record<1 | 2 | 3, GridNoteEvent[]> = { 1: [], 2: [], 3: [] };

  let activeBlock = new Map<1 | 2 | 3, { lineNo: number; bars: string[] }>();

  const applyItems = (
    items: BarAstItem[],
    layer: 1 | 2 | 3,
    slotStart: number,
    slotBeats: number,
    unitBeats: number,
    lineNo: number,
    barNum: number
  ) => {
    const subBeats = slotBeats / items.length;
    for (let i = 0; i < items.length; i++) {
      const t0 = slotStart + i * subBeats;
      const item = items[i];
      if (item.kind === "rest") {
        extendable[layer] = [];
      } else if (item.kind === "hold") {
        if (extendable[layer].length > 0) {
          for (const ev of extendable[layer]) {
            ev.durationBeats += subBeats;
          }
        } else {
          warnings.push({
            line: lineNo,
            bar: barNum,
            layer,
            message: 'hold "-" has no preceding note to extend; treated as rest',
          });
        }
      } else if (item.kind === "group") {
        applyItems(item.items, layer, t0, subBeats, unitBeats, lineNo, barNum);
      } else if (item.kind === "note") {
        const explicit = item.durUnits !== null;
        const durB = item.durUnits !== null ? item.durUnits * unitBeats : subBeats;
        const ev: GridNoteEvent = {
          onsetBeat: t0,
          durationBeats: durB,
          keyIdx: item.keyIdx,
          layer,
          offsetMs: item.offsetMs,
          strumOffsetMs: 0,
          explicitDur: explicit,
        };
        gridEvents.push(ev);
        extendable[layer] = explicit ? [] : [ev];
      } else if (item.kind === "chord") {
        const newExt: GridNoteEvent[] = [];
        for (let mIdx = 0; mIdx < item.members.length; mIdx++) {
          const member = item.members[mIdx];
          const effDurUnits = member.durUnits !== null ? member.durUnits : item.durUnits;
          const explicit = effDurUnits !== null;
          const durB = effDurUnits !== null ? effDurUnits * unitBeats : subBeats;
          const strumOff = item.strumMs !== null ? mIdx * item.strumMs : 0;
          const ev: GridNoteEvent = {
            onsetBeat: t0,
            durationBeats: durB,
            keyIdx: member.keyIdx,
            layer,
            offsetMs: item.offsetMs + member.offsetMs,
            strumOffsetMs: strumOff,
            explicitDur: explicit,
          };
          gridEvents.push(ev);
          if (!explicit) newExt.push(ev);
        }
        extendable[layer] = newExt;
      }
    }
  };

  const flushBlock = () => {
    if (activeBlock.size === 0) return;
    const entries = Array.from(activeBlock.entries());
    const [firstLayer, firstVal] = entries[0];
    const expectedBars = firstVal.bars.length;
    for (const [layer, val] of entries) {
      if (val.bars.length !== expectedBars) {
        throw new SkytuneParseError(
          "E_BLOCK_BAR_MISMATCH",
          `layer @${layer} has ${val.bars.length} bars, expected ${expectedBars} bars to match @${firstLayer}`,
          { line: val.lineNo, bar: currentBar, layer }
        );
      }
    }

    const barBeats = curTimeNum * (4 / curTimeDen);
    const unitBeats = (curUnitNum / curUnitDen) * 4;
    const sortedLayers = Array.from(activeBlock.keys()).sort((a, b) => a - b);

    for (let bOff = 0; bOff < expectedBars; bOff++) {
      const barNum = currentBar + bOff;
      const barStartBeat = currentAbsBeat + bOff * barBeats;
      for (const layer of sortedLayers) {
        const val = activeBlock.get(layer)!;
        const parsedItems = parseBarItems(val.bars[bOff], curStrum, {
          line: val.lineNo,
          bar: barNum,
          layer,
        });
        if (parsedItems.length === 0) {
          throw new SkytuneParseError("E_SYNTAX", "empty bar (use | . | for whole-bar rest)", {
            line: val.lineNo,
            bar: barNum,
            layer,
          });
        }
        if (
          parsedItems.length === 1 &&
          (parsedItems[0].kind === "rest" || parsedItems[0].kind === "hold")
        ) {
          applyItems(parsedItems, layer, barStartBeat, barBeats, unitBeats, val.lineNo, barNum);
        } else {
          if (parsedItems.length !== curUnitsPerBar) {
            throw new SkytuneParseError(
              "E_BAR_BEAT_MISMATCH",
              `expected ${curUnitsPerBar} units (time ${curTimeNum}/${curTimeDen}, unit ${curUnitNum}/${curUnitDen}), got ${parsedItems.length}`,
              { line: val.lineNo, bar: barNum, layer }
            );
          }
          applyItems(parsedItems, layer, barStartBeat, barBeats, unitBeats, val.lineNo, barNum);
        }
      }
    }

    currentBar += expectedBars;
    currentAbsBeat += expectedBars * barBeats;
    activeBlock = new Map();
  };

  const splitBarLine = (content: string, lineNo: number, layer: number): string[] => {
    const s = content.trim();
    if (!s.startsWith("|")) {
      throw new SkytuneParseError("E_SYNTAX", 'track line must contain "| ... |"', {
        line: lineNo,
        layer,
      });
    }
    let inner = s.slice(1);
    if (inner.endsWith("|")) inner = inner.slice(0, -1);
    const parts = inner.split("|");
    if (parts.length === 0) {
      throw new SkytuneParseError("E_SYNTAX", "empty track line", { line: lineNo, layer });
    }
    for (const p of parts) {
      if (!p.trim()) {
        throw new SkytuneParseError("E_SYNTAX", 'empty bar "||" (use "| . |" for whole-bar rest)', {
          line: lineNo,
          layer,
        });
      }
    }
    return parts;
  };

  let inRaw = false;
  let usedRaw = false;
  let prevRawMs = 0;
  let pendingRawSection: string | null = null;
  let rawNoteCounter = 0;

  for (let j = headerEnd + 1; j < totalLines; j++) {
    const lineNo = j + 1;
    const rawLn = stripBodyComment(lines[j]).trim();
    if (!rawLn) {
      if (!inRaw) flushBlock();
      continue;
    }

    if (inRaw) {
      const mSec = /^\[([^\[\]]+)\]$/.exec(rawLn);
      if (mSec) {
        pendingRawSection = mSec[1].trim();
        continue;
      }
      const tokens = tokenizeRawLine(rawLn, lineNo);
      for (const tok of tokens) {
        const colonIdx = tok.indexOf(":");
        if (colonIdx === -1) {
          throw new SkytuneParseError(
            "E_SYNTAX",
            `invalid @raw event "${tok}" (expected <ms>:<key> or +<delta>:<key>)`,
            { line: lineNo }
          );
        }
        const tStr = tok.slice(0, colonIdx);
        const targetStr = tok.slice(colonIdx + 1);
        if (!/^\+?\d+$/.test(tStr)) {
          throw new SkytuneParseError("E_SYNTAX", `invalid @raw timestamp "${tStr}" in "${tok}"`, {
            line: lineNo,
          });
        }
        const tMs = tStr.startsWith("+") ? prevRawMs + parseInt(tStr.slice(1), 10) : parseInt(tStr, 10);
        prevRawMs = tMs;

        if (pendingRawSection !== null) {
          rawSections.push([tMs, pendingRawSection]);
          pendingRawSection = null;
        }

        let memberToks: string[];
        if (targetStr.startsWith("[") && targetStr.endsWith("]")) {
          const inner = targetStr.slice(1, -1).trim();
          if (!inner) {
            throw new SkytuneParseError("E_SYNTAX", `empty @raw chord in "${tok}"`, { line: lineNo });
          }
          memberToks = inner.split(/\s+/);
        } else {
          memberToks = [targetStr];
        }

        for (const mt of memberToks) {
          const { layer, keyIdx, durationMs } = parseRawNote(mt, lineNo);
          rawNotes.push({
            id: `st_r${rawNoteCounter++}_${tMs}_${keyIdx}`,
            time: tMs,
            keyIdx,
            layer,
            ...(durationMs !== undefined ? { durationMs } : {}),
          });
        }
      }
      continue;
    }

    if (rawLn.toLowerCase() === "@raw") {
      flushBlock();
      inRaw = true;
      usedRaw = true;
      continue;
    }

    const mSec = /^\[([^\[\]]+)\]$/.exec(rawLn);
    if (mSec) {
      flushBlock();
      gridSections.push([currentAbsBeat, mSec[1].trim()]);
      continue;
    }

    if (rawLn.startsWith("@")) {
      const mTrack = /^@([123])\s*(\|.*)$/.exec(rawLn);
      if (mTrack) {
        const layer = parseInt(mTrack[1], 10) as 1 | 2 | 3;
        const bars = splitBarLine(mTrack[2], lineNo, layer);
        if (activeBlock.has(layer)) flushBlock();
        activeBlock.set(layer, { lineNo, bars });
        continue;
      }

      flushBlock();

      const mBpm = /^@bpm\s+(\d+(?:\.\d+)?)$/i.exec(rawLn);
      if (mBpm) {
        const newBpm = parseFloat(mBpm[1]);
        if (newBpm < 20 || newBpm > 360) {
          throw new SkytuneParseError("E_INVALID_HEADER", `@bpm ${newBpm} out of range (20..360)`, {
            line: lineNo,
          });
        }
        tempoPoints.push([currentAbsBeat, newBpm]);
        lastBpmBeat = currentAbsBeat;
        continue;
      }

      const mRit = /^@rit\s+(\d+(?:\.\d+)?)(?:\s+over\s+(\d+|end))?$/i.exec(rawLn);
      if (mRit) {
        const ratio = parseFloat(mRit[1]);
        if (ratio < 0.25 || ratio > 2.0) {
          throw new SkytuneParseError(
            "E_INVALID_HEADER",
            `@rit ratio ${ratio} out of range (0.25..2.0)`,
            { line: lineNo }
          );
        }
        const overStr = mRit[2];
        const barBeats = curTimeNum * (4 / curTimeDen);
        let eBeat: number | null;
        if (!overStr) {
          eBeat = currentAbsBeat + barBeats;
        } else if (overStr.toLowerCase() === "end") {
          eBeat = null;
        } else {
          const overBars = parseInt(overStr, 10);
          if (overBars < 1) {
            throw new SkytuneParseError("E_SYNTAX", "@rit over <bars> must be >= 1", { line: lineNo });
          }
          eBeat = currentAbsBeat + overBars * barBeats;
        }
        ritRanges.push({
          sBeat: currentAbsBeat,
          eBeat,
          endRatio: ratio,
          anchorBpmBeat: lastBpmBeat,
        });
        continue;
      }

      const mTime = /^@time\s+(\S+)$/i.exec(rawLn);
      if (mTime) {
        const [tn, td] = parseFraction(mTime[1], VALID_TIME_DENS, "@time", lineNo);
        curUnitsPerBar = computeUnitsPerBar(tn, td, curUnitNum, curUnitDen, lineNo);
        curTimeNum = tn;
        curTimeDen = td;
        continue;
      }

      const mUnit = /^@unit\s+(\S+)$/i.exec(rawLn);
      if (mUnit) {
        const [un, ud] = parseFraction(mUnit[1], VALID_UNIT_DENS, "@unit", lineNo);
        curUnitsPerBar = computeUnitsPerBar(curTimeNum, curTimeDen, un, ud, lineNo);
        curUnitNum = un;
        curUnitDen = ud;
        continue;
      }

      const mStrum = /^@strum\s+(\d+)$/i.exec(rawLn);
      if (mStrum) {
        const sv = parseInt(mStrum[1], 10);
        if (sv < 0 || sv > 100) {
          throw new SkytuneParseError("E_INVALID_HEADER", `@strum ${sv} out of range (0..100)`, {
            line: lineNo,
          });
        }
        curStrum = sv;
        continue;
      }

      throw new SkytuneParseError("E_SYNTAX", `unknown directive "${rawLn}"`, { line: lineNo });
    }

    if (rawLn.startsWith("|")) {
      const layer: 1 = 1;
      const bars = splitBarLine(rawLn, lineNo, layer);
      if (activeBlock.has(layer)) flushBlock();
      activeBlock.set(layer, { lineNo, bars });
      continue;
    }

    throw new SkytuneParseError("E_SYNTAX", `unexpected line "${rawLn}"`, { line: lineNo });
  }

  if (!inRaw) flushBlock();

  const notes: SheetNote[] = [...rawNotes];
  const sections: SheetSection[] = [];

  let maxGridBeat = currentAbsBeat;
  for (const ev of gridEvents) {
    maxGridBeat = Math.max(maxGridBeat, ev.onsetBeat + ev.durationBeats);
  }

  if (gridEvents.length > 0 || gridSections.length > 0) {
    const beatToMs = buildIntegrator(tempoPoints, ritRanges, maxGridBeat);
    for (let i = 0; i < gridEvents.length; i++) {
      const ev = gridEvents[i];
      const baseMs = beatToMs(ev.onsetBeat);
      const tMs = Math.max(0, baseMs + ev.offsetMs + ev.strumOffsetMs);
      const endMs = beatToMs(ev.onsetBeat + ev.durationBeats);
      const durMs = Math.max(1, endMs - baseMs);
      notes.push({
        id: `st_g${i}_${tMs}_${ev.keyIdx}`,
        time: tMs,
        keyIdx: ev.keyIdx,
        layer: ev.layer,
        durationMs: durMs,
      });
    }
    for (let i = 0; i < gridSections.length; i++) {
      const [sBeat, label] = gridSections[i];
      const eBeat = i + 1 < gridSections.length ? gridSections[i + 1][0] : maxGridBeat;
      sections.push({
        startSec: Number((beatToMs(sBeat) / 1000).toFixed(3)),
        endSec: Number((beatToMs(Math.max(sBeat, eBeat)) / 1000).toFixed(3)),
        label,
      });
    }
  }

  notes.sort((a, b) => a.time - b.time || a.keyIdx - b.keyIdx || a.layer - b.layer);

  let lastEndMs = 0;
  for (const n of notes) {
    lastEndMs = Math.max(lastEndMs, n.time + (n.durationMs ?? 0));
  }

  if (rawSections.length > 0) {
    for (let i = 0; i < rawSections.length; i++) {
      const [sMs, label] = rawSections[i];
      const eMs = i + 1 < rawSections.length ? rawSections[i + 1][0] : Math.max(sMs, lastEndMs);
      sections.push({
        startSec: Number((sMs / 1000).toFixed(3)),
        endSec: Number((Math.max(sMs, eMs) / 1000).toFixed(3)),
        label,
      });
    }
  }

  const bpmRounded = Math.max(20, Math.min(360, roundHalfUp(header.bpm)));
  const minEightBars = Math.round((60000 / Math.max(30, bpmRounded)) * 16);
  const durationMs = Math.max(minEightBars, lastEndMs + 2200);

  const document: SheetDocument = {
    name: header.title,
    author: header.author,
    transcribedBy: header.transcribedBy,
    bpm: bpmRounded,
    bitsPerPage: 16,
    pitchLevel: header.pitchLevel,
    durationMs,
    notes,
    sections,
    sourcePath,
    timeSignature: `${header.timeNum}/${header.timeDen}`,
    instrument: header.instrument,
    sourceFormat: "skytune",
  };

  return {
    document,
    header,
    warnings,
    usedRaw,
    totalBars: currentBar - 1,
  };
}

// ---------------------------------------------------------------------------
// Serializer (Grid-First + Automatic Lossless `@raw` Fallback)
// ---------------------------------------------------------------------------

function formatFloatCompact(val: number): string {
  const s = val.toFixed(3).replace(/0+$/, "").replace(/\.$/, "");
  return s || "0";
}

function formatHeaderLines(opts: {
  title: string;
  author: string;
  transcribedBy: string;
  keyName: string;
  bpm: number;
  timeSig: string;
  unit: string;
  strum: number;
  instrument: string;
}): string[] {
  const lines = [
    "---",
    `format: skytune/${SKYTUNE_FORMAT_MAJOR}`,
    `title: ${opts.title}`,
    `author: ${opts.author}`,
    `transcribedBy: ${opts.transcribedBy}`,
    `key: ${opts.keyName}`,
    `bpm: ${formatFloatCompact(opts.bpm)}`,
    `time: ${opts.timeSig}`,
    `unit: ${opts.unit}`,
  ];
  if (opts.strum !== 14) lines.push(`strum: ${opts.strum}`);
  if (opts.instrument) lines.push(`instrument: ${opts.instrument}`);
  lines.push("---");
  return lines;
}

function serializeRawBody(notes: SheetNote[], sections?: SheetSection[]): string[] {
  const ordered = [...notes].sort((a, b) => a.time - b.time || a.layer - b.layer || a.keyIdx - b.keyIdx);
  const groups: Array<{ time: number; notes: SheetNote[] }> = [];
  for (const n of ordered) {
    const t = Math.round(n.time);
    if (groups.length > 0 && groups[groups.length - 1].time === t) {
      groups[groups.length - 1].notes.push(n);
    } else {
      groups.push({ time: t, notes: [n] });
    }
  }

  const secList = [...(sections ?? [])]
    .filter((s) => s.label)
    .map((s) => ({ ms: Math.round(s.startSec * 1000), label: s.label }))
    .sort((a, b) => a.ms - b.ms);
  let secPtr = 0;

  const fmtRawNote = (n: SheetNote): string => {
    const prefix = n.layer === 1 ? "" : String(n.layer);
    const durS = n.durationMs !== undefined ? `:${Math.max(1, Math.round(n.durationMs))}` : "";
    return `${prefix}${keyIdxToAbc(n.keyIdx)}${durS}`;
  };

  const lines: string[] = ["@raw"];
  let curLine = "";
  for (const g of groups) {
    while (secPtr < secList.length && secList[secPtr].ms <= g.time) {
      if (curLine) {
        lines.push(curLine);
        curLine = "";
      }
      lines.push(`[${secList[secPtr].label}]`);
      secPtr++;
    }

    const evStr =
      g.notes.length === 1
        ? `${g.time}:${fmtRawNote(g.notes[0])}`
        : `${g.time}:[${g.notes.map(fmtRawNote).join(" ")}]`;

    if (!curLine) {
      curLine = evStr;
    } else if (curLine.length + 1 + evStr.length <= 84) {
      curLine += " " + evStr;
    } else {
      lines.push(curLine);
      curLine = evStr;
    }
  }
  if (curLine) lines.push(curLine);
  return lines;
}

interface SymBeatNote {
  absBeat: number;
  durationBeats: number;
  keyIdx: number;
  layer: 1 | 2 | 3;
  strumMs: number | null;
  offsetMs: number;
  hasDuration: boolean;
}

function chooseSubdivision(offsets: number[]): number {
  if (offsets.length === 0) return 1;
  for (const div of [1, 2, 3, 4, 6, 8]) {
    if (offsets.every((o) => Math.abs(o * div - Math.round(o * div)) <= 0.06)) {
      return div;
    }
  }
  return 4;
}

function formatBeatSlot(
  eventsInBeat: Array<{
    frac: number;
    members: Array<{ keyIdx: number; durUnits: number | null; offsetMs: number }>;
    strumMs: number | null;
  }>,
  defaultStrum: number
): string {
  if (eventsInBeat.length === 0) return ".";

  const fmtMember = (k: number, d: number | null, o: number): string => {
    let s = keyIdxToAbc(k);
    if (d !== null) s += `:${formatFloatCompact(d)}`;
    if (o !== 0) s += `@${o > 0 ? "+" : ""}${o}`;
    return s;
  };

  const fmtEvent = (
    members: Array<{ keyIdx: number; durUnits: number | null; offsetMs: number }>,
    strumMs: number | null
  ): string => {
    if (members.length === 1 && strumMs === null) {
      const m = members[0];
      return fmtMember(m.keyIdx, m.durUnits, m.offsetMs);
    }
    const durSet = new Set(members.map((m) => m.durUnits));
    const offSet = new Set(members.map((m) => m.offsetMs));
    const commonDur = durSet.size === 1 ? members[0].durUnits : null;
    const commonOff = offSet.size === 1 ? members[0].offsetMs : 0;

    const inner = members
      .map((m) =>
        fmtMember(
          m.keyIdx,
          commonDur !== null ? null : m.durUnits,
          commonOff !== 0 ? 0 : m.offsetMs
        )
      )
      .join(" ");
    const prefix = strumMs !== null ? (strumMs === defaultStrum ? "~" : `~${strumMs}`) : "";
    let out = `${prefix}[${inner}]`;
    if (commonDur !== null) out += `:${formatFloatCompact(commonDur)}`;
    if (commonOff !== 0) out += `@${commonOff > 0 ? "+" : ""}${commonOff}`;
    return out;
  };

  const div = chooseSubdivision(eventsInBeat.map((e) => e.frac));
  const buckets = new Map<
    number,
    Array<{
      members: Array<{ keyIdx: number; durUnits: number | null; offsetMs: number }>;
      strumMs: number | null;
    }>
  >();
  for (const e of eventsInBeat) {
    const slot = Math.min(div - 1, Math.max(0, Math.round(e.frac * div)));
    const arr = buckets.get(slot) ?? [];
    arr.push({ members: e.members, strumMs: e.strumMs });
    buckets.set(slot, arr);
  }

  const tokens: string[] = [];
  for (let sIdx = 0; sIdx < div; sIdx++) {
    const entries = buckets.get(sIdx);
    if (!entries) {
      tokens.push(".");
      continue;
    }
    const merged: Array<{ keyIdx: number; durUnits: number | null; offsetMs: number }> = [];
    let effStrum: number | null = null;
    for (const ent of entries) {
      merged.push(...ent.members);
      if (ent.strumMs !== null) effStrum = ent.strumMs;
    }
    tokens.push(fmtEvent(merged, effStrum));
  }

  return div === 1 ? tokens[0] : `(${tokens.join(" ")})`;
}

export function serializeSkytune(
  doc: SheetDocument,
  opts?: {
    pitchLevelOverride?: number;
    mode?: "auto" | "grid" | "raw";
    strumDefault?: number;
    barsPerLine?: number;
  }
): string {
  const mode = opts?.mode ?? "auto";
  const strumDefault = opts?.strumDefault ?? 14;
  const barsPerLine = opts?.barsPerLine ?? 2;

  const pl =
    opts?.pitchLevelOverride !== undefined
      ? ((opts.pitchLevelOverride % 12) + 12) % 12
      : ((doc.pitchLevel % 12) + 12) % 12;
  const keyName = PITCH_LEVEL_NAMES[pl];
  const bpm = Math.max(20, Math.min(360, doc.bpm || 120));
  const timeSig = doc.timeSignature || "4/4";
  const instrument = doc.instrument || "piano";

  if (doc.notes.length === 0) {
    return (
      formatHeaderLines({
        title: doc.name,
        author: doc.author,
        transcribedBy: doc.transcribedBy,
        keyName,
        bpm,
        timeSig,
        unit: "1/4",
        strum: strumDefault,
        instrument,
      }).join("\n") + "\n"
    );
  }

  if (mode === "raw") {
    const hdr = formatHeaderLines({
      title: doc.name,
      author: doc.author,
      transcribedBy: doc.transcribedBy,
      keyName,
      bpm,
      timeSig,
      unit: "1/4",
      strum: strumDefault,
      instrument,
    });
    return [...hdr, "", ...serializeRawBody(doc.notes, doc.sections)].join("\n") + "\n";
  }

  const beatMs = 60000 / bpm;
  const ordered = [...doc.notes].sort((a, b) => a.time - b.time || a.layer - b.layer || a.keyIdx - b.keyIdx);

  const nearestGridBeat = (tMs: number): [number, number] => {
    const rawB = tMs / beatMs;
    let bestB = Math.round(rawB * 4) / 4;
    let bestErr = Math.abs(tMs - roundHalfUp(bestB * beatMs));
    const tripB = Math.round(rawB * 3) / 3;
    const tripErr = Math.abs(tMs - roundHalfUp(tripB * beatMs));
    if (tripErr + 1 < bestErr) {
      bestB = tripB;
      bestErr = tripErr;
    }
    return [bestB, tMs - roundHalfUp(bestB * beatMs)];
  };

  let alignedCount = 0;
  const symNotes: SymBeatNote[] = [];

  const byLayer = new Map<1 | 2 | 3, SheetNote[]>();
  for (const n of ordered) {
    const arr = byLayer.get(n.layer) ?? [];
    arr.push(n);
    byLayer.set(n.layer, arr);
  }

  for (const [layer, lnotes] of byLayer.entries()) {
    let i = 0;
    while (i < lnotes.length) {
      const run: SheetNote[] = [lnotes[i]];
      const usedKeys = new Set<number>([lnotes[i].keyIdx]);
      let j = i + 1;
      while (j < lnotes.length) {
        const dt = lnotes[j].time - run[run.length - 1].time;
        if (dt >= 6 && dt <= 30 && !usedKeys.has(lnotes[j].keyIdx)) {
          run.push(lnotes[j]);
          usedKeys.add(lnotes[j].keyIdx);
          j++;
        } else {
          break;
        }
      }

      if (run.length >= 3) {
        const diffs: number[] = [];
        for (let k = 0; k < run.length - 1; k++) diffs.push(run[k + 1].time - run[k].time);
        const avgStep = roundHalfUp(diffs.reduce((a, b) => a + b, 0) / diffs.length);
        if (diffs.every((d) => Math.abs(d - avgStep) <= 3)) {
          const [baseB, delta] = nearestGridBeat(run[0].time);
          if (Math.abs(delta) <= 18) alignedCount += run.length;
          for (let rIdx = 0; rIdx < run.length; rIdx++) {
            const rn = run[rIdx];
            const expectedT = roundHalfUp(baseB * beatMs) + rIdx * avgStep;
            const resid = rn.time - expectedT;
            symNotes.push({
              absBeat: baseB,
              durationBeats: rn.durationMs !== undefined ? rn.durationMs / beatMs : 0.5,
              keyIdx: rn.keyIdx,
              layer,
              strumMs: avgStep,
              offsetMs: Math.abs(resid) >= 2 ? resid : 0,
              hasDuration: rn.durationMs !== undefined,
            });
          }
          i = j;
          continue;
        }
      }

      const n = lnotes[i];
      const [gb, delta] = nearestGridBeat(n.time);
      if (Math.abs(delta) <= 18) alignedCount++;
      symNotes.push({
        absBeat: gb,
        durationBeats: n.durationMs !== undefined ? n.durationMs / beatMs : 0.5,
        keyIdx: n.keyIdx,
        layer,
        strumMs: null,
        offsetMs: Math.abs(delta) >= 2 ? delta : 0,
        hasDuration: n.durationMs !== undefined,
      });
      i++;
    }
  }

  const fitRatio = alignedCount / Math.max(1, ordered.length);
  if (mode === "auto" && fitRatio < 0.95) {
    const hdr = formatHeaderLines({
      title: doc.name,
      author: doc.author,
      transcribedBy: doc.transcribedBy,
      keyName,
      bpm,
      timeSig,
      unit: "1/4",
      strum: strumDefault,
      instrument,
    });
    return [...hdr, "", ...serializeRawBody(doc.notes, doc.sections)].join("\n") + "\n";
  }

  const mTs = /^(\d+)\/(\d+)$/.exec(timeSig);
  const timeNum = mTs ? parseInt(mTs[1], 10) : 4;
  const timeDen = mTs ? parseInt(mTs[2], 10) : 4;
  const barBeats = timeNum * (4 / timeDen);
  const unitNum = 1;
  const unitDen = timeDen === 8 && timeNum % 2 === 1 ? 8 : 4;
  const unitBeats = (unitNum / unitDen) * 4;
  const unitsPerBar = Math.max(1, Math.round(barBeats / unitBeats));

  const lines = formatHeaderLines({
    title: doc.name,
    author: doc.author,
    transcribedBy: doc.transcribedBy,
    keyName,
    bpm,
    timeSig: `${timeNum}/${timeDen}`,
    unit: `${unitNum}/${unitDen}`,
    strum: strumDefault,
    instrument,
  });

  const maxBeat = Math.max(...symNotes.map((n) => n.absBeat));
  const totalBars = Math.max(1, Math.floor(maxBeat / barBeats + 1e-6) + 1);
  const layersPresent = Array.from(new Set(symNotes.map((n) => n.layer))).sort((a, b) => a - b);

  const byLayerBar = new Map<string, SymBeatNote[]>();
  const sortedSym = [...symNotes].sort(
    (a, b) => Math.round(a.absBeat * 10000) - Math.round(b.absBeat * 10000) || a.keyIdx - b.keyIdx
  );
  for (const sn of sortedSym) {
    const bIdx = Math.max(0, Math.floor(sn.absBeat / barBeats + 1e-6));
    const k = `${sn.layer}:${bIdx}`;
    const arr = byLayerBar.get(k) ?? [];
    arr.push(sn);
    byLayerBar.set(k, arr);
  }

  const secByBar = new Map<number, string[]>();
  for (const s of doc.sections) {
    if (!s.label) continue;
    const sb = Math.max(0, Math.round(((s.startSec * bpm) / 60) / barBeats));
    const arr = secByBar.get(sb) ?? [];
    arr.push(s.label);
    secByBar.set(sb, arr);
  }

  const renderBar = (layer: 1 | 2 | 3, barIdx: number): string => {
    const barNotes = byLayerBar.get(`${layer}:${barIdx}`);
    if (!barNotes || barNotes.length === 0) return ".";
    const barStart = barIdx * barBeats;

    const simGroups: Array<{ rel: number; notes: SymBeatNote[] }> = [];
    for (const bn of barNotes) {
      const rel = Math.max(0, bn.absBeat - barStart);
      if (simGroups.length > 0 && Math.abs(rel - simGroups[simGroups.length - 1].rel) <= 0.02) {
        simGroups[simGroups.length - 1].notes.push(bn);
      } else {
        simGroups.push({ rel, notes: [bn] });
      }
    }

    const unitBuckets: Array<Array<{ frac: number; notes: SymBeatNote[] }>> = Array.from(
      { length: unitsPerBar },
      () => []
    );
    for (const g of simGroups) {
      const uIdx = Math.min(unitsPerBar - 1, Math.max(0, Math.floor(g.rel / unitBeats + 1e-6)));
      const frac = Math.max(0, Math.min(0.999, (g.rel - uIdx * unitBeats) / unitBeats));
      unitBuckets[uIdx].push({ frac, notes: g.notes });
    }

    const unitTokens = new Array<string>(unitsPerBar).fill(".");
    let sustainEndUnit = -1;

    for (let uIdx = 0; uIdx < unitsPerBar; uIdx++) {
      const entries = unitBuckets[uIdx];
      if (entries.length === 0) {
        unitTokens[uIdx] = uIdx < sustainEndUnit ? "-" : ".";
        continue;
      }

      const isSingleDownbeat = entries.length === 1 && entries[0].frac <= 0.04;
      let nextOccupied = unitsPerBar;
      for (let k = uIdx + 1; k < unitsPerBar; k++) {
        if (unitBuckets[k].length > 0) {
          nextOccupied = k;
          break;
        }
      }

      const estDiv = chooseSubdivision(entries.map((e) => e.frac));
      const naturalDurBeats = unitBeats / estDiv;

      const formattedEntries = entries.map((e) => {
        let effStrum: number | null = null;
        for (const gn of e.notes) {
          if (gn.strumMs !== null && e.notes.length >= 2) {
            effStrum = gn.strumMs;
            break;
          }
        }
        const members = e.notes.map((gn) => {
          let durU: number | null = null;
          if (gn.hasDuration) {
            if (isSingleDownbeat && gn.durationBeats > unitBeats * 1.45) {
              const wholeUnits = Math.round(gn.durationBeats / unitBeats);
              if (
                Math.abs(gn.durationBeats - wholeUnits * unitBeats) <= 0.12 * unitBeats &&
                uIdx + wholeUnits <= nextOccupied
              ) {
                sustainEndUnit = Math.max(sustainEndUnit, uIdx + wholeUnits);
                durU = null;
              } else {
                durU = Number((gn.durationBeats / unitBeats).toFixed(2));
              }
            } else if (
              Math.abs(gn.durationBeats - naturalDurBeats) > Math.max(0.2 * naturalDurBeats, 0.12)
            ) {
              durU = Number((gn.durationBeats / unitBeats).toFixed(2));
            }
          }
          return { keyIdx: gn.keyIdx, durUnits: durU, offsetMs: gn.offsetMs };
        });
        return { frac: e.frac, members, strumMs: effStrum };
      });

      unitTokens[uIdx] = formatBeatSlot(formattedEntries, strumDefault);
    }

    return unitTokens.every((t) => t === ".") ? "." : unitTokens.join(" ");
  };

  lines.push("");
  let barIdx = 0;
  while (barIdx < totalBars) {
    for (const lbl of secByBar.get(barIdx) ?? []) {
      lines.push(`[${lbl}]`);
    }

    let chunkEnd = Math.min(totalBars, barIdx + barsPerLine);
    for (let probe = barIdx + 1; probe < chunkEnd; probe++) {
      if (secByBar.has(probe)) {
        chunkEnd = probe;
        break;
      }
    }

    const bStart = barIdx + 1;
    const bEnd = chunkEnd;
    lines.push(bEnd > bStart ? `# Bars ${bStart}-${bEnd}` : `# Bar ${bStart}`);

    const renderedByLayer = new Map<1 | 2 | 3, string[]>();
    for (const layer of layersPresent) {
      const arr: string[] = [];
      for (let b = barIdx; b < chunkEnd; b++) arr.push(renderBar(layer, b));
      renderedByLayer.set(layer, arr);
    }

    const colCount = chunkEnd - barIdx;
    const colWidths: number[] = [];
    for (let c = 0; c < colCount; c++) {
      let maxW = 1;
      for (const layer of layersPresent) {
        maxW = Math.max(maxW, renderedByLayer.get(layer)![c].length);
      }
      colWidths.push(maxW);
    }

    const singleL1 = layersPresent.length === 1 && layersPresent[0] === 1;
    for (const layer of layersPresent) {
      const cols = renderedByLayer.get(layer)!.map((s, c) => s.padEnd(colWidths[c], " "));
      const prefix = singleL1 ? "" : `@${layer} `;
      lines.push(`${prefix}| ${cols.join(" | ")} |`);
    }
    lines.push("");
    barIdx = chunkEnd;
  }

  return lines.join("\n").trimEnd() + "\n";
}
