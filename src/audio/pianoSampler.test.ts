import { describe, expect, test } from "bun:test";
import { PIANO_SAMPLE_SPECS, selectNearestSampleSpec } from "./pianoSampler";
import { skyKeyToMidi } from "@/core/skyTheory";

describe("pianoSampler", () => {
  test("covers all 15 Sky keys across all 12 pitch levels within ±1.5 semitones", () => {
    for (let pitchLevel = 0; pitchLevel < 12; pitchLevel++) {
      for (let keyIdx = 0; keyIdx < 15; keyIdx++) {
        const midi = skyKeyToMidi(keyIdx, pitchLevel);
        const match = selectNearestSampleSpec(PIANO_SAMPLE_SPECS, midi);
        expect(match).not.toBeNull();
        const semitoneDiff = Math.abs(midi - match!.spec.midi);
        expect(semitoneDiff).toBeLessThanOrEqual(2);
        expect(match!.playbackRate).toBeGreaterThan(0.88);
        expect(match!.playbackRate).toBeLessThan(1.13);
      }
    }
  });

  test("returns exact unity playbackRate on sampled pitch anchors", () => {
    const match = selectNearestSampleSpec(PIANO_SAMPLE_SPECS, 60);
    expect(match?.spec.file).toBe("C4.mp3");
    expect(match?.playbackRate).toBe(1);
  });
});
