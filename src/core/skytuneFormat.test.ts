import { describe, expect, test } from "bun:test";
import { parseSkyStudioText } from "./sheetParser";
import {
  isSkytuneText,
  parseSkytune,
  serializeSkytune,
  SkytuneParseError,
} from "./skytuneFormat";

const COMPLEX_FIXTURE = `---
format: skytune/1
title: Cello & Harp Conformance Suite
author: sky-tune
transcribedBy: sky-tune test
key: D
bpm: 72
time: 4/4
unit: 1/4
strum: 14
instrument: cello
---

[Intro]
# Cross-bar sustain, dotted 8th+16th, triplets, explicit duration, strum, and micro-nudge
@1 | B3 - - - | - - (B5 B4 B3) (B2 - - B3) |
@2 | A1 - A5 - | [A1:4 B3] . ~[A1 A5 B3] B2@+12 |

[Bridge]
@bpm 96
@time 3/4
@1 | B3 - B5 | - |
@2 | . | A1 - - |

[Outro]
@time 4/4
@rit 0.65 over 2
@1 | (B5 B4) (B3 B2) (B1 A5) (B1 B2) | ~20[A1 A5 B3 C5] - - - |
@2 | A1 A5 B1 A3 | . - - - |
`;

const RAW_FIXTURE = `---
format: skytune/1
title: Raw Fallback Test
key: G
bpm: 88
instrument: cello
---

@raw
[Opening]
0:2A1:1600 417:2A5 833:B3:1200 +417:B5
2500:[2A5:1500 B3:600] +500:3C5:900
`;

describe("skytuneFormat v1", () => {
  test("parses complex grid fixture with sustains, triplets, strum, @bpm, and @rit", () => {
    expect(isSkytuneText(COMPLEX_FIXTURE)).toBe(true);
    const parsed = parseSkytune(COMPLEX_FIXTURE);
    const doc = parsed.document;

    expect(doc.name).toBe("Cello & Harp Conformance Suite");
    expect(doc.pitchLevel).toBe(2);
    expect(doc.bpm).toBe(72);
    expect(doc.timeSignature).toBe("4/4");
    expect(doc.instrument).toBe("cello");
    expect(doc.sourceFormat).toBe("skytune");
    expect(parsed.totalBars).toBe(6);
    expect(parsed.usedRaw).toBe(false);
    expect(doc.sections.map((s) => s.label)).toEqual(["Intro", "Bridge", "Outro"]);

    // Cross-bar Cello hold: 6 beats at 72 BPM = 5000ms
    const l1B3Bar1 = doc.notes.filter((n) => n.layer === 1 && n.time === 0 && n.keyIdx === 7);
    expect(l1B3Bar1).toHaveLength(1);
    expect(l1B3Bar1[0].durationMs).toBe(5000);

    // Explicit :4 inside chord [A1:4 B3] on L2 bar 2
    const l2Bar2A1 = doc.notes.filter(
      (n) => n.layer === 2 && n.keyIdx === 0 && Math.abs(n.time - 3333) <= 1
    );
    expect(l2Bar2A1).toHaveLength(1);
    expect(l2Bar2A1[0].durationMs).toBe(3334);

    // Strum chord ~[A1 A5 B3] at beat 6 (5000ms) -> 5000, 5014, 5028
    const strumHits = doc.notes.filter((n) => n.layer === 2 && n.time >= 4999 && n.time <= 5035);
    expect(strumHits.map((n) => [n.time, n.keyIdx])).toEqual([
      [5000, 0],
      [5014, 4],
      [5028, 7],
    ]);

    // Micro-nudge B2@+12 at 5845ms
    expect(doc.notes.some((n) => n.layer === 2 && n.keyIdx === 6 && n.time === 5845)).toBe(true);

    // Whole-bar hold | - | in Bridge Bar 4 -> B5 holds 2500ms
    expect(doc.notes.some((n) => n.layer === 1 && n.keyIdx === 9 && n.durationMs === 2500)).toBe(true);

    // Custom ~20[...] strum in Outro
    const outroC5 = doc.notes.filter((n) => n.layer === 1 && n.keyIdx === 14).at(-1)!;
    const outroA1 = doc.notes.filter((n) => n.layer === 1 && n.keyIdx === 0).at(-1)!;
    expect(outroC5.time - outroA1.time).toBe(60);
  });

  test("parses and round-trips @raw lossless fallback", () => {
    const parsed = parseSkytune(RAW_FIXTURE);
    expect(parsed.usedRaw).toBe(true);
    const doc = parsed.document;
    expect(doc.pitchLevel).toBe(7);
    expect(doc.notes.map((n) => [n.time, n.layer, n.keyIdx, n.durationMs ?? null])).toEqual([
      [0, 2, 0, 1600],
      [417, 2, 4, null],
      [833, 1, 7, 1200],
      [1250, 1, 9, null],
      [2500, 2, 4, 1500],
      [2500, 1, 7, 600],
      [3000, 3, 14, 900],
    ]);
    expect(doc.sections[0].label).toBe("Opening");

    const serialized = serializeSkytune(doc, { mode: "raw" });
    const reparsed = parseSkytune(serialized).document;
    expect(reparsed.notes.map((n) => [n.time, n.layer, n.keyIdx, n.durationMs ?? null])).toEqual(
      doc.notes.map((n) => [n.time, n.layer, n.keyIdx, n.durationMs ?? null])
    );
  });

  test("parseSkyStudioText auto-detects .skytune seamlessly", () => {
    const doc = parseSkyStudioText(COMPLEX_FIXTURE, "Fallback", "demo.skytune");
    expect(doc.name).toBe("Cello & Harp Conformance Suite");
    expect(doc.sourceFormat).toBe("skytune");
    expect(doc.notes.length).toBeGreaterThan(20);
  });

  test("rejects invalid pitches, bar mismatches, and bad versions with structured codes", () => {
    try {
      parseSkytune("---\nformat: skytune/1\n---\n| A1 A2 A6 A4 |\n");
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(SkytuneParseError);
      expect((err as SkytuneParseError).code).toBe("E_INVALID_PITCH");
      expect(String(err)).toContain("B1");
    }

    expect(() => parseSkytune("---\nformat: skytune/1\n---\n| 1 2 3 4 |\n")).toThrow(
      SkytuneParseError
    );

    try {
      parseSkytune("---\nformat: skytune/1\ntime: 4/4\nunit: 1/4\n---\n| A1 A2 A3 A4 A5 |\n");
      expect.unreachable();
    } catch (err) {
      expect((err as SkytuneParseError).code).toBe("E_BAR_BEAT_MISMATCH");
    }

    try {
      parseSkytune("---\nformat: skytune/1\n---\n@1 | A1 A2 A3 A4 | B1 B2 B3 B4 |\n@2 | A1 A2 A3 A4 |\n");
      expect.unreachable();
    } catch (err) {
      expect((err as SkytuneParseError).code).toBe("E_BLOCK_BAR_MISMATCH");
    }

    try {
      parseSkytune("---\nformat: skytune/2\n---\n| A1 A2 A3 A4 |\n");
      expect.unreachable();
    } catch (err) {
      expect((err as SkytuneParseError).code).toBe("E_FORMAT_VERSION");
    }
  });

  test("auto serialization chooses grid for quantized sheets and @raw for unquantized sheets", () => {
    const gridDoc = parseSkytune(
      "---\nformat: skytune/1\ntitle: Clean\nbpm: 120\ninstrument: cello\n---\n@1 | B3 - B5 C2 |\n@2 | A1 - - - |\n"
    ).document;
    const outGrid = serializeSkytune(gridDoc, { mode: "auto" });
    expect(outGrid).not.toContain("@raw");
    const back = parseSkytune(outGrid).document;
    expect(back.notes.map((n) => [n.time, n.keyIdx, n.layer, n.durationMs])).toEqual(
      gridDoc.notes.map((n) => [n.time, n.keyIdx, n.layer, n.durationMs])
    );

    const freeDoc = {
      ...gridDoc,
      notes: [
        { id: "1", time: 113, keyIdx: 0, layer: 1 as const },
        { id: "2", time: 389, keyIdx: 2, layer: 1 as const },
        { id: "3", time: 741, keyIdx: 4, layer: 2 as const, durationMs: 520 },
        { id: "4", time: 1088, keyIdx: 7, layer: 1 as const },
      ],
    };
    const outRaw = serializeSkytune(freeDoc, { mode: "auto" });
    expect(outRaw).toContain("@raw");
    const backRaw = parseSkytune(outRaw).document;
    expect(backRaw.notes.map((n) => [n.time, n.keyIdx, n.layer, n.durationMs ?? null])).toEqual([
      [113, 0, 1, null],
      [389, 2, 1, null],
      [741, 4, 2, 520],
      [1088, 7, 1, null],
    ]);
  });
});
