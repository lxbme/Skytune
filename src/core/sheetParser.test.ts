import { describe, expect, test } from "bun:test";
import {
  createEmptySheet,
  decodeSheetBytes,
  encodeUtf16LeWithBom,
  parseSkyKeyString,
  parseSkyStudioText,
  serializeSkyStudioJson,
} from "./sheetParser";
import {
  getPcKeysForLayout,
  midiToFreq,
  pcKeyEventToSkyIndex,
  skyKeyToMidi,
  skyKeyToNoteName,
} from "./skyTheory";

describe("skyTheory", () => {
  test("maps 15 Sky keys accurately across pitchLevels", () => {
    expect(skyKeyToMidi(0, 0)).toBe(60); // C4
    expect(skyKeyToMidi(7, 0)).toBe(72); // C5
    expect(skyKeyToMidi(14, 0)).toBe(84); // C6
    expect(skyKeyToMidi(0, 7)).toBe(55); // G3 (warm centered octave for keys G..B)
    expect(skyKeyToMidi(0, 7, 60)).toBe(67); // Explicit base octave override
    expect(skyKeyToNoteName(6, 7)).toBe("F#4");
    expect(Math.round(midiToFreq(69))).toBe(440);
  });

  test("maps PC keyboard layouts cleanly", () => {
    expect(pcKeyEventToSkyIndex("y", "yuiop")).toBe(0);
    expect(pcKeyEventToSkyIndex("/", "yuiop")).toBe(14);
    expect(pcKeyEventToSkyIndex("q", "qwert")).toBe(0);
    expect(pcKeyEventToSkyIndex("b", "qwert")).toBe(14);
    expect(pcKeyEventToSkyIndex("1", "12345")).toBe(0);
    expect(pcKeyEventToSkyIndex("g", "12345")).toBe(14);
    expect(getPcKeysForLayout("12345")[0]).toBe("1");
    expect(getPcKeysForLayout("12345")[14]).toBe("g");
  });
});

describe("sheetParser", () => {
  test("parses key strings with and without layer prefix", () => {
    expect(parseSkyKeyString("1Key0")).toEqual({ layer: 1, keyIdx: 0 });
    expect(parseSkyKeyString("2Key14")).toEqual({ layer: 2, keyIdx: 14 });
    expect(parseSkyKeyString("Key7")).toEqual({ layer: 1, keyIdx: 7 });
    expect(parseSkyKeyString("1Key99")).toBeNull();
  });

  test("decodes UTF-16LE Sky Studio .txt bytes and roundtrips JSON", () => {
    const sample = JSON.stringify([
      {
        name: "Sky Test",
        bpm: 112,
        pitchLevel: 7,
        songNotes: [
          { time: 1000, key: "2Key0" },
          { time: 500, key: "1Key4" },
        ],
      },
    ]);

    // Encode as UTF-16LE with BOM (standard Sky Studio Android/iOS .txt export)
    const buf = new Uint8Array(2 + sample.length * 2);
    buf[0] = 0xff;
    buf[1] = 0xfe;
    for (let i = 0; i < sample.length; i++) {
      const code = sample.charCodeAt(i);
      buf[2 + i * 2] = code & 0xff;
      buf[2 + i * 2 + 1] = code >> 8;
    }

    const decoded = decodeSheetBytes(buf);
    const doc = parseSkyStudioText(decoded);
    expect(doc.name).toBe("Sky Test");
    expect(doc.pitchLevel).toBe(7);
    expect(doc.bpm).toBe(112);
    // Should be chronologically sorted
    expect(doc.notes.map((n) => n.time)).toEqual([500, 1000]);
    expect(doc.notes[0].keyIdx).toBe(4);
    expect(doc.notes[1].layer).toBe(2);

    const exported = JSON.parse(serializeSkyStudioJson(doc, 2));
    expect(exported[0].pitchLevel).toBe(2);
    expect(exported[0].songNotes).toEqual([
      { time: 500, key: "1Key4" },
      { time: 1000, key: "2Key0" },
    ]);
  });

  test("encodes UTF-16LE with BOM and creates blank editable sheets", () => {
    const blank = createEmptySheet("Draft", 108, 5);
    expect(blank.name).toBe("Draft");
    expect(blank.bpm).toBe(108);
    expect(blank.pitchLevel).toBe(5);
    expect(blank.notes).toEqual([]);

    const serialized = serializeSkyStudioJson(blank);
    const bytes = encodeUtf16LeWithBom(serialized);
    expect(bytes[0]).toBe(0xff);
    expect(bytes[1]).toBe(0xfe);
    expect(decodeSheetBytes(bytes)).toBe(serialized);
  });
});
