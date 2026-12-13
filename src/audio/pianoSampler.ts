/**
 * Offline Multisampled Acoustic Studio Piano (Salamander Grand Piano — Yamaha C5, CC BY 3.0).
 *
 * Features:
 * - 17 minor-third stereo samples (C3..C7, max ±1.5 semitone shift = zero formant artifacts)
 * - Automatic attack onset detection (eliminates MP3 encoder padding latency)
 * - Automatic early-body RMS loudness leveling across all 17 zones (neutral, even scale response)
 * - Restrained voice-layer separation (clear neutral L1 melody, warmer recessed L2 accompaniment)
 * - Natural register-scaled damper release & gentle voice-stealing polyphony cap
 */

import { midiToFreq, PianoVoicing } from "@/core/skyTheory";

export interface PianoSampleSpec {
  readonly midi: number;
  readonly file: string;
}

export const PIANO_SAMPLE_SPECS: readonly PianoSampleSpec[] = [
  { midi: 48, file: "C3.mp3" },
  { midi: 51, file: "Ds3.mp3" },
  { midi: 54, file: "Fs3.mp3" },
  { midi: 57, file: "A3.mp3" },
  { midi: 60, file: "C4.mp3" },
  { midi: 63, file: "Ds4.mp3" },
  { midi: 66, file: "Fs4.mp3" },
  { midi: 69, file: "A4.mp3" },
  { midi: 72, file: "C5.mp3" },
  { midi: 75, file: "Ds5.mp3" },
  { midi: 78, file: "Fs5.mp3" },
  { midi: 81, file: "A5.mp3" },
  { midi: 84, file: "C6.mp3" },
  { midi: 87, file: "Ds6.mp3" },
  { midi: 90, file: "Fs6.mp3" },
  { midi: 93, file: "A6.mp3" },
  { midi: 96, file: "C7.mp3" },
];

export interface LoadedPianoSample {
  midi: number;
  buffer: AudioBuffer;
  onsetSec: number;
  normGain: number;
}

interface ActiveVoice {
  stopAt: number;
  gain: GainNode;
  source: AudioScheduledSourceNode;
}

const TARGET_BODY_RMS = 0.055;
const MAX_CONCURRENT_VOICES = 40;

/**
 * Pure helper: select the closest multisample zone for a target MIDI note and compute exact playbackRate.
 */
export function selectNearestSampleSpec<T extends { midi: number }>(
  specs: readonly T[],
  targetMidi: number
): { spec: T; playbackRate: number } | null {
  if (specs.length === 0) return null;
  let best = specs[0];
  let bestDist = Math.abs(targetMidi - best.midi);
  for (let i = 1; i < specs.length; i++) {
    const dist = Math.abs(targetMidi - specs[i].midi);
    if (dist < bestDist) {
      bestDist = dist;
      best = specs[i];
    }
  }
  const semitoneDiff = targetMidi - best.midi;
  return {
    spec: best,
    playbackRate: Math.pow(2, semitoneDiff / 12),
  };
}

/**
 * Analyze decoded stereo piano buffer to find exact hammer-strike onset & balanced loudness gain.
 */
function analyzeSampleBuffer(buffer: AudioBuffer): { onsetSec: number; normGain: number } {
  const sr = buffer.sampleRate;
  const ch0 = buffer.getChannelData(0);
  const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : null;
  const len = ch0.length;

  // Locate peak amplitude in the first 0.5s
  const scanPeakEnd = Math.min(len, Math.floor(sr * 0.5));
  let peak = 0;
  for (let i = 0; i < scanPeakEnd; i++) {
    const v = ch1 ? (Math.abs(ch0[i]) + Math.abs(ch1[i])) * 0.5 : Math.abs(ch0[i]);
    if (v > peak) peak = v;
  }

  // Locate exact hammer onset (>2.2% of peak) and back up 1.5ms to keep natural attack
  const threshold = Math.max(0.002, peak * 0.022);
  let onsetIdx = 0;
  const scanOnsetEnd = Math.min(len, Math.floor(sr * 0.12));
  for (let i = 0; i < scanOnsetEnd; i++) {
    const v = ch1 ? (Math.abs(ch0[i]) + Math.abs(ch1[i])) * 0.5 : Math.abs(ch0[i]);
    if (v >= threshold) {
      onsetIdx = Math.max(0, i - Math.floor(sr * 0.0015));
      break;
    }
  }

  // Compute early-body RMS (first 320ms after onset) for balanced cross-keyboard leveling
  const rmsEnd = Math.min(len, onsetIdx + Math.floor(sr * 0.32));
  let sumSq = 0;
  let count = 0;
  for (let i = onsetIdx; i < rmsEnd; i++) {
    const s = ch1 ? (ch0[i] + ch1[i]) * 0.5 : ch0[i];
    sumSq += s * s;
    count += 1;
  }
  const rms = count > 0 ? Math.sqrt(sumSq / count) : TARGET_BODY_RMS;
  const normGain = Math.max(0.55, Math.min(2.1, TARGET_BODY_RMS / Math.max(0.012, rms)));

  return {
    onsetSec: onsetIdx / sr,
    normGain,
  };
}

export class StudioPianoSampler {
  private rawCache = new Map<number, ArrayBuffer>();
  private decodedSamples: LoadedPianoSample[] = [];
  private prefetchPromise: Promise<void> | null = null;
  private decodePromise: Promise<void> | null = null;
  private decodedForCtx: AudioContext | null = null;
  private activeVoices: ActiveVoice[] = [];

  private getSampleUrl(file: string): string {
    const meta = import.meta as ImportMeta & { env?: { BASE_URL?: string } };
    const base = meta.env?.BASE_URL || "/";
    const cleanBase = base.endsWith("/") ? base : `${base}/`;
    return `${cleanBase}samples/piano/${file}`;
  }

  /**
   * Eagerly prefetch bundled MP3 bytes into memory (safe no-op in non-DOM test runtimes).
   */
  public prefetch(): Promise<void> {
    if (typeof window === "undefined" || typeof fetch !== "function") {
      return Promise.resolve();
    }
    if (this.prefetchPromise) return this.prefetchPromise;

    this.prefetchPromise = Promise.all(
      PIANO_SAMPLE_SPECS.map(async (spec) => {
        try {
          const resp = await fetch(this.getSampleUrl(spec.file));
          if (!resp.ok) return;
          const buf = await resp.arrayBuffer();
          this.rawCache.set(spec.midi, buf);
        } catch {
          // Ignore individual fetch error; fallback synth covers any missing sample
        }
      })
    ).then(() => undefined);

    return this.prefetchPromise;
  }

  /**
   * Ensure all prefetched Yamaha C5 samples are decoded for the given AudioContext.
   */
  public ensureLoaded(ctx: AudioContext): Promise<void> {
    if (this.decodedForCtx === ctx && this.decodePromise) {
      return this.decodePromise;
    }
    this.decodedForCtx = ctx;
    this.decodedSamples = [];

    // Decode mid-register first (A3..A5) so core melodies are ready within milliseconds
    const orderedSpecs = [...PIANO_SAMPLE_SPECS].sort(
      (a, b) => Math.abs(a.midi - 69) - Math.abs(b.midi - 69)
    );

    this.decodePromise = this.prefetch().then(async () => {
      await Promise.all(
        orderedSpecs.map(async (spec) => {
          const raw = this.rawCache.get(spec.midi);
          if (!raw) return;
          try {
            const decoded = await ctx.decodeAudioData(raw.slice(0));
            const { onsetSec, normGain } = analyzeSampleBuffer(decoded);
            this.decodedSamples.push({
              midi: spec.midi,
              buffer: decoded,
              onsetSec,
              normGain,
            });
            this.decodedSamples.sort((a, b) => a.midi - b.midi);
          } catch {
            // Skip malformed decode cleanly
          }
        })
      );
    });

    return this.decodePromise;
  }

  public isReady(): boolean {
    return this.decodedSamples.length > 0;
  }

  /**
   * Trigger one restrained, neutral Yamaha C5 studio piano note.
   */
  public scheduleNote(
    ctx: AudioContext,
    dryBus: AudioNode,
    wetBus: AudioNode,
    midi: number,
    layer: 1 | 2 | 3,
    when: number,
    voicing: PianoVoicing
  ) {
    this.pruneVoices(ctx.currentTime);

    const match = selectNearestSampleSpec(this.decodedSamples, midi);
    if (!match) {
      this.scheduleFallbackAcousticNote(ctx, dryBus, wetBus, midi, layer, when, voicing);
      return;
    }

    const { spec: sample, playbackRate } = match;
    const isMelody = layer === 1;

    // Gentle high-register taming so upper notes stay poised & never pierce
    const highRegisterTame = midi > 80 ? Math.pow(0.968, midi - 80) : 1.0;
    const layerGain = isMelody ? 0.78 : 0.48;
    const peakGain = layerGain * sample.normGain * highRegisterTame;

    // Register-scaled musical damper decay (prevents muddy chord buildup on fast passages)
    const registerNorm = Math.max(0, Math.min(1, (midi - 48) / 42));
    const sustainSec = (3.1 - registerNorm * 1.45) * (isMelody ? 1.0 : 0.88);
    const availableSec = Math.max(
      0.5,
      (sample.buffer.duration - sample.onsetSec) / playbackRate
    );
    const totalDur = Math.min(availableSec, sustainSec);
    const releaseStart = Math.max(0.18, totalDur - 0.52);

    const src = ctx.createBufferSource();
    src.buffer = sample.buffer;
    src.playbackRate.setValueAtTime(playbackRate, when);

    // Subtle voicing lowpass: keeps tone restrained, warm, and naturally separated by layer
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    const cutoffHz =
      voicing === "soft"
        ? isMelody
          ? 4200
          : 2500
        : isMelody
          ? 9200
          : 4800;
    filter.frequency.setValueAtTime(cutoffHz, when);
    filter.Q.setValueAtTime(0.55, when);

    const noteGain = ctx.createGain();
    noteGain.gain.setValueAtTime(0.0001, when);
    noteGain.gain.linearRampToValueAtTime(peakGain, when + 0.002);
    noteGain.gain.setValueAtTime(peakGain, when + releaseStart);
    noteGain.gain.exponentialRampToValueAtTime(0.0005, when + totalDur);

    // Subtle player-perspective stereo image (bass slightly left, treble slightly right)
    const panVal = Math.max(-0.2, Math.min(0.2, ((midi - 69) / 24) * 0.18));
    let tailNode: AudioNode = noteGain;
    if (typeof ctx.createStereoPanner === "function") {
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(panVal, when);
      noteGain.connect(panner);
      tailNode = panner;
    }

    src.connect(filter);
    filter.connect(noteGain);
    tailNode.connect(dryBus);
    tailNode.connect(wetBus);

    src.start(when, sample.onsetSec, totalDur * playbackRate + 0.05);
    src.stop(when + totalDur + 0.04);

    this.registerVoice(ctx.currentTime, {
      stopAt: when + totalDur + 0.05,
      gain: noteGain,
      source: src,
    });
  }

  /**
   * Smoothly damp all ringing voices (like releasing the sustain pedal on Pause / Stop).
   */
  public releaseAll(ctx: AudioContext | null, fadeSec = 0.085) {
    if (!ctx) {
      this.activeVoices = [];
      return;
    }
    const now = ctx.currentTime;
    for (const v of this.activeVoices) {
      try {
        v.gain.gain.cancelScheduledValues(now);
        v.gain.gain.setValueAtTime(Math.max(0.0005, v.gain.gain.value), now);
        v.gain.gain.exponentialRampToValueAtTime(0.0001, now + fadeSec);
        v.source.stop(now + fadeSec + 0.02);
      } catch {
        // Ignore already-stopped source
      }
    }
    this.activeVoices = [];
  }

  private registerVoice(now: number, voice: ActiveVoice) {
    this.activeVoices.push(voice);
    if (this.activeVoices.length > MAX_CONCURRENT_VOICES) {
      const oldest = this.activeVoices.shift();
      if (oldest) {
        try {
          oldest.gain.gain.cancelScheduledValues(now);
          oldest.gain.gain.setValueAtTime(Math.max(0.0005, oldest.gain.gain.value), now);
          oldest.gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.025);
          oldest.source.stop(now + 0.035);
        } catch {
          // Ignore
        }
      }
    }
  }

  private pruneVoices(now: number) {
    if (this.activeVoices.length === 0) return;
    this.activeVoices = this.activeVoices.filter((v) => v.stopAt > now);
  }

  /**
   * Restrained, neutral fallback synthesis used only during the initial ~30ms before samples decode
   * (or in non-browser unit tests).
   */
  private scheduleFallbackAcousticNote(
    ctx: AudioContext,
    dryBus: AudioNode,
    wetBus: AudioNode,
    midi: number,
    layer: 1 | 2 | 3,
    when: number,
    voicing: PianoVoicing
  ) {
    const freq = midiToFreq(midi);
    const isMelody = layer === 1;
    const peakGain = isMelody ? 0.2 : 0.12;
    const dur = 1.45;
    const hfDamp = Math.max(0.18, Math.min(1.0, 440 / Math.max(freq, 180)));

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(voicing === "soft" ? 2400 : 4800, when);

    const noteGain = ctx.createGain();
    noteGain.gain.setValueAtTime(0.0001, when);
    noteGain.gain.linearRampToValueAtTime(peakGain, when + 0.007);
    noteGain.gain.exponentialRampToValueAtTime(0.0005, when + dur);

    filter.connect(noteGain);
    noteGain.connect(dryBus);
    noteGain.connect(wetBus);

    const partials: Array<[number, number]> = [
      [1, 1.0],
      [2, 0.34 * hfDamp],
      [3, 0.12 * hfDamp],
      [4, 0.04 * hfDamp],
    ];

    for (const [ratio, amp] of partials) {
      const f = freq * ratio;
      if (f > ctx.sampleRate * 0.42) continue;
      const osc = ctx.createOscillator();
      const pGain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(f, when);
      pGain.gain.setValueAtTime(amp, when);
      if (ratio > 1.5) {
        pGain.gain.exponentialRampToValueAtTime(0.0008, when + dur / (ratio * 0.72));
      }
      osc.connect(pGain);
      pGain.connect(filter);
      osc.start(when);
      osc.stop(when + dur + 0.04);
    }
  }
}
