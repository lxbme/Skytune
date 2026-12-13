import React, { useEffect, useRef, useState } from "react";
import {
  FileAudio,
  Pause,
  Play,
  Repeat,
  SkipBack,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { skyAudioEngine } from "@/audio/audioEngine";
import {
  formatTimeMs,
  PianoVoicing,
  PITCH_LEVEL_LABELS_CN,
  PITCH_LEVEL_NAMES,
} from "@/core/skyTheory";
import { AudioMixPreset, useStudioStore } from "@/store/studioStore";
import { PlayButtonEarCrown, ThemeScallopTrim } from "@/themes/ThemeArtwork";
import { useEffectiveTheme } from "@/themes/useEffectiveTheme";

interface PlayerDockProps {
  onPickAudio: () => void;
}

/**
 * Unified Bottom Player & Audio Deck:
 * Uses theme pack tokens & scrubber palette on Perform tab, and automatically
 * reverts to neutral matte studio dark when Edit tab is active.
 */
export const PlayerDock: React.FC<PlayerDockProps> = ({ onPickAudio }) => {
  const scrubberCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const scrubberWrapRef = useRef<HTMLDivElement | null>(null);
  const draggingScrubRef = useRef(false);
  const mixerPopoverRef = useRef<HTMLDivElement | null>(null);

  const [mixerOpen, setMixerOpen] = useState(false);

  const sheet = useStudioStore((s) => s.sheet);
  const origAudioName = useStudioStore((s) => s.origAudioName);
  const origDurationMs = useStudioStore((s) => s.origDurationMs);
  const origPeaks = useStudioStore((s) => s.origPeaks);
  const isPlaying = useStudioStore((s) => s.isPlaying);
  const displayTimeMs = useStudioStore((s) => s.displayTimeMs);
  const speed = useStudioStore((s) => s.speed);
  const pitchLevel = useStudioStore((s) => s.pitchLevel);
  const pianoVoicing = useStudioStore((s) => s.pianoVoicing);
  const skyVolume = useStudioStore((s) => s.skyVolume);
  const origVolume = useStudioStore((s) => s.origVolume);
  const reverbWet = useStudioStore((s) => s.reverbWet);
  const syncOffsetMs = useStudioStore((s) => s.syncOffsetMs);
  const mixPreset = useStudioStore((s) => s.mixPreset);
  const layer1Enabled = useStudioStore((s) => s.layer1Enabled);
  const layer2Enabled = useStudioStore((s) => s.layer2Enabled);
  const loopStartMs = useStudioStore((s) => s.loopStartMs);
  const loopEndMs = useStudioStore((s) => s.loopEndMs);

  const togglePlay = useStudioStore((s) => s.togglePlay);
  const seek = useStudioStore((s) => s.seek);
  const setDisplayTimeMs = useStudioStore((s) => s.setDisplayTimeMs);
  const setSpeed = useStudioStore((s) => s.setSpeed);
  const setPitchLevel = useStudioStore((s) => s.setPitchLevel);
  const setPianoVoicing = useStudioStore((s) => s.setPianoVoicing);
  const setSkyVolume = useStudioStore((s) => s.setSkyVolume);
  const setOrigVolume = useStudioStore((s) => s.setOrigVolume);
  const setReverbWet = useStudioStore((s) => s.setReverbWet);
  const setSyncOffsetMs = useStudioStore((s) => s.setSyncOffsetMs);
  const setMixPreset = useStudioStore((s) => s.setMixPreset);
  const clearOriginalAudio = useStudioStore((s) => s.clearOriginalAudio);
  const toggleLayer1 = useStudioStore((s) => s.toggleLayer1);
  const toggleLayer2 = useStudioStore((s) => s.toggleLayer2);
  const setLoopStart = useStudioStore((s) => s.setLoopStart);
  const setLoopEnd = useStudioStore((s) => s.setLoopEnd);
  const clearLoop = useStudioStore((s) => s.clearLoop);

  const { theme, showDecorations } = useEffectiveTheme();
  const scrubber = theme.scrubber;
  const hasPlayEarCrown =
    showDecorations && theme.buttonLogos.playButtonStyle === "ear-crown";

  const totalDurMs = Math.max(sheet.durationMs, origDurationMs, 1000);
  const hasLoop = loopStartMs !== null && loopEndMs !== null && loopEndMs > loopStartMs;
  const keyShort = PITCH_LEVEL_NAMES[((pitchLevel % 12) + 12) % 12];

  // Close mixer popover on outside click
  useEffect(() => {
    if (!mixerOpen) return;
    const onDocDown = (e: MouseEvent) => {
      if (mixerPopoverRef.current && !mixerPopoverRef.current.contains(e.target as Node)) {
        setMixerOpen(false);
      }
    };
    window.addEventListener("mousedown", onDocDown);
    return () => window.removeEventListener("mousedown", onDocDown);
  }, [mixerOpen]);

  // Sync numeric clock at ~15Hz while playing
  useEffect(() => {
    if (!isPlaying) return;
    const id = window.setInterval(() => {
      setDisplayTimeMs(skyAudioEngine.getCurrentTimeMs());
    }, 65);
    return () => window.clearInterval(id);
  }, [isPlaying, setDisplayTimeMs]);

  // Integrated overview scrubber (note density + optional audio waveform)
  useEffect(() => {
    const canvas = scrubberCanvasRef.current;
    const wrap = scrubberWrapRef.current;
    if (!canvas || !wrap) return;

    let rafId = 0;

    const render = () => {
      const dpr = window.devicePixelRatio || 1;
      const rect = wrap.getBoundingClientRect();
      const width = Math.max(200, Math.floor(rect.width));
      const height = Math.max(20, Math.floor(rect.height));

      if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
      }

      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const curMs = skyAudioEngine.getCurrentTimeMs();
      const px = Math.max(0, Math.min(width, (curMs / totalDurMs) * width));
      const midY = height / 2;

      // Base
      ctx.fillStyle = scrubber.bg;
      ctx.fillRect(0, 0, width, height);

      // Played progress wash
      ctx.fillStyle = scrubber.playedWash;
      ctx.fillRect(0, 0, px, height);

      // A-B Loop region
      if (loopStartMs !== null && loopEndMs !== null && loopEndMs > loopStartMs) {
        const x1 = (loopStartMs / totalDurMs) * width;
        const x2 = (loopEndMs / totalDurMs) * width;
        ctx.fillStyle = scrubber.loopWash;
        ctx.fillRect(x1, 0, Math.max(2, x2 - x1), height);
        ctx.fillStyle = scrubber.loopEdge;
        ctx.fillRect(x1, 0, 1.5, height);
        ctx.fillRect(x2 - 1.5, 0, 1.5, height);
      }

      // Reference audio waveform
      if (origPeaks.length > 0 && origDurationMs > 0) {
        const usableW = (origDurationMs / totalDurMs) * width;
        const step = usableW / origPeaks.length;
        for (let i = 0; i < origPeaks.length; i++) {
          const x = i * step;
          const amp = origPeaks[i] * (height * 0.42);
          ctx.fillStyle = x <= px ? scrubber.wavePlayed : scrubber.waveUnplayed;
          ctx.fillRect(x, midY - amp, Math.max(1, step - 0.5), Math.max(1, amp * 2));
        }
      }

      // Sky sheet note density ticks
      for (const n of sheet.notes) {
        const nx = (n.time / totalDurMs) * width;
        const ny = height - 3 - (n.keyIdx / 14) * (height - 6);
        ctx.fillStyle =
          n.layer === 1
            ? nx <= px
              ? scrubber.noteL1Played
              : scrubber.noteL1Unplayed
            : nx <= px
              ? scrubber.noteL2Played
              : scrubber.noteL2Unplayed;
        ctx.fillRect(nx, ny, 1.5, 2);
      }

      // Playhead
      ctx.fillStyle = scrubber.playhead;
      ctx.fillRect(Math.max(0, px - 0.75), 0, 1.5, height);

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, [sheet, origPeaks, origDurationMs, totalDurMs, loopStartMs, loopEndMs, scrubber]);

  const scrubFromClientX = (clientX: number) => {
    const el = scrubberWrapRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    seek(ratio * totalDurMs);
  };

  const handleScrubPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    draggingScrubRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    scrubFromClientX(e.clientX);
  };

  const handleScrubPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!draggingScrubRef.current) return;
    scrubFromClientX(e.clientX);
  };

  const handleScrubPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!draggingScrubRef.current) return;
    draggingScrubRef.current = false;
    e.currentTarget.releasePointerCapture(e.pointerId);
  };

  return (
    <footer className="relative z-20 shrink-0 border-t border-[var(--st-border-subtle)] bg-[var(--st-bg-surface)] select-none transition-colors duration-200">
      {/* Subtle scalloped accent on PlayerDock top edge when enabled by theme pack */}
      {showDecorations && theme.decorations.playerDockRibbon && <ThemeScallopTrim position="top" />}

      {/* Integrated Micro-Timeline Scrubber */}
      <div
        ref={scrubberWrapRef}
        className="group relative h-[22px] w-full border-b border-[var(--st-border-divider)]"
        style={{ backgroundColor: scrubber.bg }}
        title="点击或拖动跳转播放进度"
      >
        <canvas
          ref={scrubberCanvasRef}
          onPointerDown={handleScrubPointerDown}
          onPointerMove={handleScrubPointerMove}
          onPointerUp={handleScrubPointerUp}
          className="block h-full w-full cursor-pointer"
        />
      </div>

      {/* Main Unified 3-Zone Control Row */}
      <div className="grid h-[50px] grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 px-3.5 text-[12px]">
        {/* Left Zone: Track Meta + L1/L2 Layer Toggles */}
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="min-w-0">
            <div className="truncate text-[12px] font-medium text-[var(--st-text-primary)] leading-tight">
              {sheet.name}
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-[var(--st-text-muted)] tabular-nums">
              <span>{keyShort} 大调</span>
              <span>·</span>
              <span>{sheet.bpm} BPM</span>
              <span>·</span>
              <span>{sheet.notes.length} 音</span>
            </div>
          </div>

          <div className="hidden h-5 w-px bg-[var(--st-border-subtle)] sm:block" />

          <div className="hidden items-center gap-1 sm:flex">
            <button
              type="button"
              onClick={toggleLayer1}
              className={`rounded px-2 py-0.5 text-[11px] font-medium border transition-colors cursor-pointer ${
                layer1Enabled
                  ? "border-[var(--st-accent-l1-border)] bg-[var(--st-accent-l1-soft)] text-[var(--st-accent-l1-text)]"
                  : "border-[var(--st-border-subtle)] bg-[var(--st-bg-elevated)] text-[var(--st-text-muted)] line-through"
              }`}
              title="开关主旋律声部 (Layer 1)"
            >
              L1 主旋律
            </button>
            <button
              type="button"
              onClick={toggleLayer2}
              className={`rounded px-2 py-0.5 text-[11px] font-medium border transition-colors cursor-pointer ${
                layer2Enabled
                  ? "border-[var(--st-accent-l2-border)] bg-[var(--st-accent-l2-soft)] text-[var(--st-accent-l2-text)]"
                  : "border-[var(--st-border-subtle)] bg-[var(--st-bg-elevated)] text-[var(--st-text-muted)] line-through"
              }`}
              title="开关伴奏声部 (Layer 2)"
            >
              L2 伴奏
            </button>
          </div>
        </div>

        {/* Center Zone: Primary Transport + Timecode + Compact A-B Loop */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => seek(0)}
            className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--st-text-secondary)] hover:bg-[var(--st-bg-hover)] hover:text-[var(--st-text-primary)] transition-colors cursor-pointer"
            title="回到开头"
          >
            <SkipBack className="h-3.5 w-3.5 fill-current" />
          </button>

          <button
            type="button"
            onClick={togglePlay}
            className="relative flex h-8 w-8 items-center justify-center rounded-full bg-[var(--st-cta-bg)] text-[var(--st-cta-text)] hover:bg-[var(--st-cta-hover)] active:scale-95 transition-transform cursor-pointer shadow-xs"
            title="播放 / 暂停 (Space)"
          >
            {hasPlayEarCrown && <PlayButtonEarCrown />}
            {isPlaying ? (
              <Pause className="h-4 w-4 fill-current" />
            ) : (
              <Play className="ml-0.5 h-4 w-4 fill-current" />
            )}
          </button>

          {/* Compact A-B Loop */}
          <div className="flex items-center rounded-md border border-[var(--st-border-subtle)] bg-[var(--st-bg-input)] p-0.5 text-[10px]">
            <span
              className={`px-1 ${
                hasLoop ? "text-[var(--st-accent-l1)]" : "text-[var(--st-text-muted)]"
              }`}
              title="A-B 区间循环"
            >
              <Repeat className="h-3 w-3" />
            </span>
            <button
              type="button"
              onClick={() => setLoopStart(Math.round(skyAudioEngine.getCurrentTimeMs()))}
              className={`rounded px-1.5 py-0.5 tabular-nums cursor-pointer ${
                loopStartMs !== null
                  ? "bg-[var(--st-accent-l1-soft)] text-[var(--st-accent-l1-text)]"
                  : "text-[var(--st-text-secondary)] hover:text-[var(--st-text-primary)]"
              }`}
              title="设当前时间为循环起点 A"
            >
              A
            </button>
            <button
              type="button"
              onClick={() => setLoopEnd(Math.round(skyAudioEngine.getCurrentTimeMs()))}
              className={`rounded px-1.5 py-0.5 tabular-nums cursor-pointer ${
                loopEndMs !== null
                  ? "bg-[var(--st-accent-l1-soft)] text-[var(--st-accent-l1-text)]"
                  : "text-[var(--st-text-secondary)] hover:text-[var(--st-text-primary)]"
              }`}
              title="设当前时间为循环终点 B"
            >
              B
            </button>
            {(loopStartMs !== null || loopEndMs !== null) && (
              <button
                type="button"
                onClick={clearLoop}
                className="rounded px-1 text-[var(--st-text-muted)] hover:text-[var(--st-status-danger)] cursor-pointer"
                title="清除循环"
              >
                ×
              </button>
            )}
          </div>

          <div className="ml-1 font-mono text-[11px] tabular-nums text-[var(--st-text-secondary)]">
            <span className="text-[var(--st-text-primary)]">{formatTimeMs(displayTimeMs)}</span>
            <span className="mx-1 text-[var(--st-text-muted)]">/</span>
            <span>{formatTimeMs(totalDurMs)}</span>
          </div>
        </div>

        {/* Right Zone: Speed, Key, Instrument, Volume & Reference Audio Mixer Popover */}
        <div className="flex items-center justify-end gap-2">
          {/* Speed */}
          <div className="flex items-center gap-1 rounded-md border border-[var(--st-border-subtle)] bg-[var(--st-bg-input)] px-1.5 py-0.5">
            <input
              type="range"
              min={0.25}
              max={2.0}
              step={0.05}
              value={speed}
              onChange={(e) => setSpeed(parseFloat(e.target.value))}
              className="studio-slider hidden w-14 lg:block"
              title="播放与自动弹奏倍速"
            />
            <button
              type="button"
              onClick={() => setSpeed(1.0)}
              className="w-10 text-center font-mono text-[11px] tabular-nums text-[var(--st-text-body)] hover:text-[var(--st-accent-l1)] cursor-pointer"
              title="点击重置倍速为 1.00x"
            >
              {speed.toFixed(2)}x
            </button>
          </div>

          {/* Pitch Level */}
          <select
            value={pitchLevel}
            onChange={(e) => setPitchLevel(parseInt(e.target.value, 10))}
            className="h-7 rounded-md border border-[var(--st-border-subtle)] bg-[var(--st-bg-elevated)] px-1.5 text-[11px] text-[var(--st-text-body)] hover:border-[var(--st-border-strong)] focus:border-[var(--st-accent-l1)] focus:outline-none cursor-pointer"
            title="实时移调（光遇 pitchLevel）"
          >
            {PITCH_LEVEL_LABELS_CN.map((label, idx) => (
              <option key={idx} value={idx}>
                {label}
                {idx === sheet.pitchLevel ? " · 原调" : ""}
              </option>
            ))}
          </select>

          {/* Quick Master Volume */}
          <div className="hidden items-center gap-1 xl:flex">
            <button
              type="button"
              onClick={() => setSkyVolume(skyVolume > 0 ? 0 : 0.85)}
              className="text-[var(--st-text-secondary)] hover:text-[var(--st-text-primary)] cursor-pointer"
              title={skyVolume === 0 ? "取消静音" : "静音"}
            >
              {skyVolume === 0 ? (
                <VolumeX className="h-3.5 w-3.5" />
              ) : (
                <Volume2 className="h-3.5 w-3.5" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1.2}
              step={0.05}
              value={skyVolume}
              onChange={(e) => setSkyVolume(parseFloat(e.target.value))}
              className="studio-slider w-14"
              title="琴谱音量"
            />
          </div>

          {/* Mixer & Reference Audio Popover Trigger */}
          <div ref={mixerPopoverRef} className="relative">
            <button
              type="button"
              onClick={() => setMixerOpen((v) => !v)}
              className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-[11px] font-medium transition-colors cursor-pointer ${
                mixerOpen
                  ? "border-[var(--st-accent-l1-border)] bg-[var(--st-bg-active)] text-[var(--st-text-primary)]"
                  : "border-[var(--st-border-subtle)] bg-[var(--st-bg-elevated)] text-[var(--st-text-secondary)] hover:text-[var(--st-text-primary)]"
              }`}
              title="混音、混响与原曲 A/B 对照"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">混音</span>
              {origAudioName && (
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--st-status-ok)]" />
              )}
            </button>

            {mixerOpen && (
              <div className="absolute bottom-9 right-0 z-50 w-[300px] rounded-lg border border-[var(--st-border-strong)] bg-[var(--st-bg-elevated)] p-3 text-[11px] shadow-xl">
                <div className="flex items-center justify-between pb-2 border-b border-[var(--st-border-divider)]">
                  <span className="font-semibold text-[var(--st-text-primary)]">
                    声音与原曲 A/B 对照
                  </span>
                  <button
                    type="button"
                    onClick={() => setMixerOpen(false)}
                    className="text-[var(--st-text-muted)] hover:text-[var(--st-text-primary)] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Studio Piano Voicing, Volume & Room Reverb */}
                <div className="mt-2.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--st-text-secondary)]">钢琴音色</span>
                    <div className="inline-flex rounded-md border border-[var(--st-border-subtle)] bg-[var(--st-bg-input)] p-0.5">
                      {(
                        [
                          ["neutral", "中性原声"],
                          ["soft", "柔和弱音"],
                        ] as Array<[PianoVoicing, string]>
                      ).map(([id, label]) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setPianoVoicing(id)}
                          className={`rounded px-2 py-0.5 text-[10.5px] font-medium transition-colors cursor-pointer ${
                            pianoVoicing === id
                              ? "bg-[var(--st-bg-active)] text-[var(--st-text-primary)]"
                              : "text-[var(--st-text-secondary)] hover:text-[var(--st-text-primary)]"
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="flex flex-col gap-1">
                    <div className="flex justify-between text-[var(--st-text-secondary)]">
                      <span>琴谱音量</span>
                      <span className="font-mono tabular-nums text-[var(--st-text-body)]">
                        {Math.round(skyVolume * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1.2}
                      step={0.05}
                      value={skyVolume}
                      onChange={(e) => setSkyVolume(parseFloat(e.target.value))}
                      className="studio-slider w-full"
                    />
                  </label>

                  <label className="flex flex-col gap-1">
                    <div className="flex justify-between text-[var(--st-text-secondary)]">
                      <span>空间混响</span>
                      <span className="font-mono tabular-nums text-[var(--st-text-body)]">
                        {Math.round(reverbWet * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={0.65}
                      step={0.05}
                      value={reverbWet}
                      onChange={(e) => setReverbWet(parseFloat(e.target.value))}
                      className="studio-slider w-full"
                    />
                  </label>
                </div>

                {/* Reference Audio Section */}
                <div className="mt-3 border-t border-[var(--st-border-divider)] pt-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-[var(--st-text-body)]">原曲对照音频</span>
                    {origAudioName ? (
                      <button
                        type="button"
                        onClick={clearOriginalAudio}
                        className="text-[10px] text-[var(--st-text-secondary)] hover:text-[var(--st-status-danger)] cursor-pointer"
                      >
                        移除
                      </button>
                    ) : null}
                  </div>

                  {!origAudioName ? (
                    <button
                      type="button"
                      onClick={() => {
                        setMixerOpen(false);
                        onPickAudio();
                      }}
                      className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-md border border-[var(--st-border-subtle)] bg-[var(--st-bg-active)] py-1.5 text-[11px] font-medium text-[var(--st-text-body)] hover:bg-[var(--st-bg-hover)] hover:text-[var(--st-text-primary)] cursor-pointer"
                    >
                      <FileAudio className="h-3.5 w-3.5 text-[var(--st-status-ok)]" />
                      <span>加载原曲 (MP3 / WAV / FLAC)</span>
                    </button>
                  ) : (
                    <div className="mt-2 space-y-2.5">
                      <div className="flex items-center justify-between rounded-md border border-[var(--st-border-subtle)] bg-[var(--st-bg-input)] px-2 py-1">
                        <span className="truncate text-[var(--st-status-ok)]" title={origAudioName}>
                          {origAudioName}
                        </span>
                        <button
                          type="button"
                          onClick={onPickAudio}
                          className="ml-2 shrink-0 text-[10px] text-[var(--st-text-secondary)] hover:text-[var(--st-text-primary)] cursor-pointer"
                        >
                          更换
                        </button>
                      </div>

                      {/* A/B Mode Switch */}
                      <div className="grid grid-cols-3 rounded-md border border-[var(--st-border-subtle)] bg-[var(--st-bg-input)] p-0.5">
                        {(
                          [
                            ["sky", "仅琴谱"],
                            ["both", "双轨"],
                            ["orig", "仅原曲"],
                          ] as Array<[AudioMixPreset, string]>
                        ).map(([id, label]) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() => setMixPreset(id)}
                            className={`rounded py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                              mixPreset === id
                                ? "bg-[var(--st-bg-active)] text-[var(--st-text-primary)]"
                                : "text-[var(--st-text-secondary)] hover:text-[var(--st-text-primary)]"
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>

                      <label className="flex flex-col gap-1">
                        <div className="flex justify-between text-[var(--st-text-secondary)]">
                          <span>原曲音量</span>
                          <span className="font-mono tabular-nums text-[var(--st-text-body)]">
                            {Math.round(origVolume * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={1.2}
                          step={0.05}
                          value={origVolume}
                          onChange={(e) => setOrigVolume(parseFloat(e.target.value))}
                          className="studio-slider w-full"
                        />
                      </label>

                      <label className="flex flex-col gap-1">
                        <div className="flex justify-between text-[var(--st-text-secondary)]">
                          <span>同步偏移微调</span>
                          <span className="font-mono tabular-nums text-[var(--st-text-body)]">
                            {syncOffsetMs >= 0 ? `+${syncOffsetMs}` : syncOffsetMs}ms
                          </span>
                        </div>
                        <input
                          type="range"
                          min={-500}
                          max={500}
                          step={10}
                          value={syncOffsetMs}
                          onChange={(e) => setSyncOffsetMs(parseInt(e.target.value, 10))}
                          className="studio-slider w-full"
                        />
                      </label>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </footer>
  );
};
