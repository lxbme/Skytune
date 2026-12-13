/**
 * Precision Web Audio Lookahead Scheduler & Restrained Acoustic Studio Piano Engine.
 *
 * Uses offline-bundled Salamander Grand Piano (Yamaha C5) multisamples with:
 * - Soft-knee mastering dynamics compression (clip-free chords)
 * - Frequency-damped natural stereo studio room reverb (zero harsh white noise)
 * - Synchronized original reference audio playback with A/B solo & offset calibration
 */

import { StudioPianoSampler } from "@/audio/pianoSampler";
import { SheetNote } from "@/core/sheetParser";
import { PianoVoicing, skyKeyToMidi } from "@/core/skyTheory";

export interface PlaybackParams {
  notes: SheetNote[];
  pitchLevel: number;
  pianoVoicing: PianoVoicing;
  speed: number;
  skyVolume: number;
  origVolume: number;
  reverbWet: number;
  syncOffsetMs: number;
  layer1Enabled: boolean;
  layer2Enabled: boolean;
  loopStartMs: number | null;
  loopEndMs: number | null;
  durationMs: number;
}

export type NoteTriggerCallback = (keyIdx: number, layer: 1 | 2 | 3) => void;

class SkyAudioEngine {
  private ctx: AudioContext | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;
  private skyDryGain: GainNode | null = null;
  private skyWetGain: GainNode | null = null;
  private convolver: ConvolverNode | null = null;
  private origGain: GainNode | null = null;

  private sampler = new StudioPianoSampler();

  private origBuffer: AudioBuffer | null = null;
  private origSource: AudioBufferSourceNode | null = null;
  private origWaveformPeaks: Float32Array = new Float32Array(0);

  private isPlaying = false;
  private anchorCtxTime = 0;
  private anchorSongMs = 0;
  private nextNoteIdx = 0;
  private schedulerTimer: number | null = null;

  private params: PlaybackParams = {
    notes: [],
    pitchLevel: 0,
    pianoVoicing: "neutral",
    speed: 1.0,
    skyVolume: 0.85,
    origVolume: 0.55,
    reverbWet: 0.14,
    syncOffsetMs: 0,
    layer1Enabled: true,
    layer2Enabled: true,
    loopStartMs: null,
    loopEndMs: null,
    durationMs: 10000,
  };

  private onNoteTrigger: NoteTriggerCallback | null = null;
  private onEnded: (() => void) | null = null;
  private pendingVisualTimers: number[] = [];

  constructor() {
    // Eagerly prefetch bundled Yamaha C5 sample bytes in the background
    void this.sampler.prefetch();
  }

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();

      // Transparent soft-knee studio compressor so dense chords never clip
      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -14;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 2.4;
      this.compressor.attack.value = 0.008;
      this.compressor.release.value = 0.16;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.92;
      this.masterGain.connect(this.compressor);
      this.compressor.connect(this.ctx.destination);

      this.skyDryGain = this.ctx.createGain();
      this.skyWetGain = this.ctx.createGain();
      this.origGain = this.ctx.createGain();

      this.convolver = this.ctx.createConvolver();
      this.convolver.buffer = this.createStudioRoomImpulse(this.ctx, 1.35);

      this.skyDryGain.connect(this.masterGain);
      this.skyWetGain.connect(this.convolver);
      this.convolver.connect(this.masterGain);
      this.origGain.connect(this.masterGain);

      this.applyGains();
      void this.sampler.ensureLoaded(this.ctx);
    } else if (!this.sampler.isReady()) {
      void this.sampler.ensureLoaded(this.ctx);
    }

    if (this.ctx.state === "suspended") {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  /**
   * Warm, frequency-damped stereo wooden-room impulse (12ms pre-delay, progressive HF roll-off).
   * Produces natural studio air instead of harsh raw white-noise hiss.
   */
  private createStudioRoomImpulse(ctx: AudioContext, durationSec: number): AudioBuffer {
    const sr = ctx.sampleRate;
    const length = Math.floor(sr * durationSec);
    const preDelaySamples = Math.floor(sr * 0.012);
    const impulse = ctx.createBuffer(2, length, sr);

    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      let lp = 0;
      let hpPrev = 0;
      let hpOut = 0;

      for (let i = preDelaySamples; i < length; i++) {
        const t = (i - preDelaySamples) / Math.max(1, length - preDelaySamples);
        // Smooth studio decay: tight early reflection body + gentle tail
        const env = 0.55 * Math.exp(-t * 4.8) + 0.45 * Math.pow(1 - t, 3.2);
        const white = Math.random() * 2 - 1;

        // Progressive one-pole lowpass (darkens naturally over time like wooden acoustic walls)
        const alpha = Math.max(0.06, 0.32 * (1 - t * 0.72));
        lp = lp + alpha * (white - lp);

        // Gentle DC / sub-rumble highpass (~110Hz) so room tail stays clean
        hpOut = 0.985 * (hpOut + lp - hpPrev);
        hpPrev = lp;

        data[i] = hpOut * env * 0.55;
      }
    }
    return impulse;
  }

  private applyGains() {
    if (!this.ctx || !this.skyDryGain || !this.skyWetGain || !this.origGain) return;
    const now = this.ctx.currentTime;
    const skyVol = Math.max(0, Math.min(1.5, this.params.skyVolume));
    const wet = Math.max(0, Math.min(0.65, this.params.reverbWet));
    this.skyDryGain.gain.setTargetAtTime(skyVol * (1 - wet * 0.28), now, 0.015);
    this.skyWetGain.gain.setTargetAtTime(skyVol * wet * 0.62, now, 0.015);
    this.origGain.gain.setTargetAtTime(Math.max(0, Math.min(1.5, this.params.origVolume)), now, 0.015);
  }

  public setCallbacks(onTrigger: NoteTriggerCallback, onEnded: () => void) {
    this.onNoteTrigger = onTrigger;
    this.onEnded = onEnded;
  }

  public updateParams(partial: Partial<PlaybackParams>) {
    const prevSpeed = this.params.speed;
    const prevOffset = this.params.syncOffsetMs;
    const wasPlaying = this.isPlaying;
    const curMs = this.getCurrentTimeMs();

    this.params = { ...this.params, ...partial };
    this.applyGains();

    if (
      wasPlaying &&
      ((partial.speed !== undefined && partial.speed !== prevSpeed) ||
        (partial.syncOffsetMs !== undefined && partial.syncOffsetMs !== prevOffset))
    ) {
      this.reanchorAt(curMs);
    }
  }

  public async loadOriginalAudio(
    arrayBuffer: ArrayBuffer
  ): Promise<{ durationMs: number; peaks: Float32Array }> {
    const ctx = this.ensureContext();
    const copy = arrayBuffer.slice(0);
    const decoded = await ctx.decodeAudioData(copy);
    this.origBuffer = decoded;
    this.origWaveformPeaks = this.extractPeaks(decoded, 900);
    if (this.isPlaying) {
      this.startOrigSourceAt(this.getCurrentTimeMs());
    }
    return {
      durationMs: Math.round(decoded.duration * 1000),
      peaks: this.origWaveformPeaks,
    };
  }

  public clearOriginalAudio() {
    this.stopOrigSource();
    this.origBuffer = null;
    this.origWaveformPeaks = new Float32Array(0);
  }

  public hasOriginalAudio(): boolean {
    return this.origBuffer !== null;
  }

  public getOriginalPeaks(): Float32Array {
    return this.origWaveformPeaks;
  }

  private extractPeaks(buffer: AudioBuffer, bucketCount: number): Float32Array {
    const ch0 = buffer.getChannelData(0);
    const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : null;
    const peaks = new Float32Array(bucketCount);
    const step = Math.max(1, Math.floor(ch0.length / bucketCount));
    let globalMax = 0.001;

    for (let i = 0; i < bucketCount; i++) {
      const start = i * step;
      const end = Math.min(ch0.length, start + step);
      let maxVal = 0;
      for (let j = start; j < end; j += 4) {
        const v = ch1 ? (Math.abs(ch0[j]) + Math.abs(ch1[j])) * 0.5 : Math.abs(ch0[j]);
        if (v > maxVal) maxVal = v;
      }
      peaks[i] = maxVal;
      if (maxVal > globalMax) globalMax = maxVal;
    }
    for (let i = 0; i < bucketCount; i++) {
      peaks[i] /= globalMax;
    }
    return peaks;
  }

  /** Trigger a single Sky note immediately (manual keyboard/mouse/editor audition) */
  public triggerKeyNow(keyIdx: number, layer: 1 | 2 | 3 = 1) {
    const ctx = this.ensureContext();
    this.scheduleNoteSound(ctx, keyIdx, layer, ctx.currentTime);
    this.onNoteTrigger?.(keyIdx, layer);
  }

  private scheduleNoteSound(ctx: AudioContext, keyIdx: number, layer: 1 | 2 | 3, when: number) {
    if (!this.skyDryGain || !this.skyWetGain) return;
    const midi = skyKeyToMidi(keyIdx, this.params.pitchLevel);
    this.sampler.scheduleNote(
      ctx,
      this.skyDryGain,
      this.skyWetGain,
      midi,
      layer,
      when,
      this.params.pianoVoicing
    );
  }

  public getCurrentTimeMs(): number {
    if (!this.isPlaying || !this.ctx) {
      return this.anchorSongMs;
    }
    const elapsedSec = Math.max(0, this.ctx.currentTime - this.anchorCtxTime);
    return this.anchorSongMs + elapsedSec * 1000 * this.params.speed;
  }

  public getIsPlaying(): boolean {
    return this.isPlaying;
  }

  public play(fromMs?: number) {
    const ctx = this.ensureContext();
    const targetMs = fromMs !== undefined ? Math.max(0, fromMs) : this.anchorSongMs;
    const effectiveStart = targetMs >= this.params.durationMs - 100 ? 0 : targetMs;

    this.isPlaying = true;
    // Wait briefly if samples are still decoding on very first playback
    void this.sampler.ensureLoaded(ctx).then(() => {
      if (!this.isPlaying) return;
      this.reanchorAt(effectiveStart);

      if (this.schedulerTimer !== null) {
        window.clearInterval(this.schedulerTimer);
      }
      this.schedulerTimer = window.setInterval(() => this.schedulerTick(), 25);
      this.schedulerTick();
    });
  }

  public pause() {
    if (!this.isPlaying) return;
    this.anchorSongMs = this.getCurrentTimeMs();
    this.isPlaying = false;
    this.clearTimers();
    this.stopOrigSource();
    this.sampler.releaseAll(this.ctx, 0.08);
  }

  public stop() {
    this.isPlaying = false;
    this.anchorSongMs = 0;
    this.nextNoteIdx = 0;
    this.clearTimers();
    this.stopOrigSource();
    this.sampler.releaseAll(this.ctx, 0.08);
  }

  public seek(ms: number) {
    const clamped = Math.max(0, Math.min(this.params.durationMs, ms));
    if (this.isPlaying) {
      this.sampler.releaseAll(this.ctx, 0.05);
      this.reanchorAt(clamped);
    } else {
      this.anchorSongMs = clamped;
      this.nextNoteIdx = this.findNextNoteIndex(clamped);
    }
  }

  private reanchorAt(songMs: number) {
    if (!this.ctx) return;
    this.clearVisualTimers();
    this.anchorSongMs = songMs;
    this.anchorCtxTime = this.ctx.currentTime + 0.015;
    this.nextNoteIdx = this.findNextNoteIndex(songMs);
    this.startOrigSourceAt(songMs);
  }

  private startOrigSourceAt(songMs: number) {
    this.stopOrigSource();
    if (!this.ctx || !this.origBuffer || !this.origGain || !this.isPlaying) return;

    const audioPosSec = (songMs + this.params.syncOffsetMs) / 1000;
    const src = this.ctx.createBufferSource();
    src.buffer = this.origBuffer;
    src.playbackRate.value = this.params.speed;
    src.connect(this.origGain);

    if (audioPosSec >= 0 && audioPosSec < this.origBuffer.duration) {
      src.start(this.anchorCtxTime, audioPosSec);
      this.origSource = src;
    } else if (audioPosSec < 0) {
      const delaySec = -audioPosSec / this.params.speed;
      src.start(this.anchorCtxTime + delaySec, 0);
      this.origSource = src;
    }
  }

  private stopOrigSource() {
    if (this.origSource) {
      try {
        this.origSource.stop();
        this.origSource.disconnect();
      } catch {
        // Ignore already-stopped source
      }
      this.origSource = null;
    }
  }

  private findNextNoteIndex(ms: number): number {
    const notes = this.params.notes;
    let lo = 0;
    let hi = notes.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (notes[mid].time < ms - 2) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  private schedulerTick() {
    if (!this.isPlaying || !this.ctx) return;
    const curMs = this.getCurrentTimeMs();
    const { notes, speed, loopStartMs, loopEndMs, durationMs } = this.params;

    if (
      loopStartMs !== null &&
      loopEndMs !== null &&
      loopEndMs > loopStartMs + 200 &&
      curMs >= loopEndMs
    ) {
      this.reanchorAt(loopStartMs);
      return;
    }

    if (curMs >= durationMs) {
      this.stop();
      this.onEnded?.();
      return;
    }

    const lookaheadMs = 130 * speed;
    const horizonMs = curMs + lookaheadMs;

    while (this.nextNoteIdx < notes.length && notes[this.nextNoteIdx].time <= horizonMs) {
      const n = notes[this.nextNoteIdx];
      this.nextNoteIdx++;

      if (loopEndMs !== null && loopStartMs !== null && n.time >= loopEndMs) {
        break;
      }
      if (n.layer === 1 && !this.params.layer1Enabled) continue;
      if (n.layer >= 2 && !this.params.layer2Enabled) continue;

      const deltaSongMs = n.time - this.anchorSongMs;
      const whenCtx = Math.max(
        this.ctx.currentTime,
        this.anchorCtxTime + deltaSongMs / (1000 * speed)
      );
      this.scheduleNoteSound(this.ctx, n.keyIdx, n.layer, whenCtx);

      const visualDelayMs = Math.max(0, (whenCtx - this.ctx.currentTime) * 1000);
      const tId = window.setTimeout(() => {
        this.onNoteTrigger?.(n.keyIdx, n.layer);
      }, visualDelayMs);
      this.pendingVisualTimers.push(tId);
    }
  }

  private clearVisualTimers() {
    for (const id of this.pendingVisualTimers) {
      window.clearTimeout(id);
    }
    this.pendingVisualTimers = [];
  }

  private clearTimers() {
    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    this.clearVisualTimers();
  }
}

export const skyAudioEngine = new SkyAudioEngine();
