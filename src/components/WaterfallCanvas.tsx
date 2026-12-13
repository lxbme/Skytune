import React, { useEffect, useRef, useState } from "react";
import { Keyboard, Minus, Plus } from "lucide-react";
import { skyAudioEngine } from "@/audio/audioEngine";
import { getKeyLabel, isTonicKey } from "@/core/skyTheory";
import { useStudioStore } from "@/store/studioStore";
import { ThemeStageDecorations, ThemeStageTachie } from "@/themes/ThemeArtwork";
import { useEffectiveTheme } from "@/themes/useEffectiveTheme";

function drawMiniHeart(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number) {
  ctx.beginPath();
  ctx.moveTo(cx, cy + size * 0.45);
  ctx.bezierCurveTo(
    cx - size * 0.9,
    cy - size * 0.1,
    cx - size * 0.55,
    cy - size * 0.85,
    cx,
    cy - size * 0.35
  );
  ctx.bezierCurveTo(
    cx + size * 0.55,
    cy - size * 0.85,
    cx + size * 0.9,
    cy - size * 0.1,
    cx,
    cy + size * 0.45
  );
  ctx.closePath();
  ctx.fill();
}

/**
 * Theme-aware Falling-Notes Waterfall Visualizer aligned to Sky's 15 keys.
 * Default theme keeps the flat matte zero-decoration studio look;
 * Imported theme packs can add pastel candy notes, subtle stage motifs,
 * heart strike accents, and reactive character tachie (立绘).
 */
export const WaterfallCanvas: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const sheet = useStudioStore((s) => s.sheet);
  const notationMode = useStudioStore((s) => s.notationMode);
  const lookaheadMs = useStudioStore((s) => s.waterfallLookaheadMs);
  const layer1Enabled = useStudioStore((s) => s.layer1Enabled);
  const layer2Enabled = useStudioStore((s) => s.layer2Enabled);
  const loopStartMs = useStudioStore((s) => s.loopStartMs);
  const loopEndMs = useStudioStore((s) => s.loopEndMs);
  const keyboardVisible = useStudioStore((s) => s.keyboardVisible);
  const isPlaying = useStudioStore((s) => s.isPlaying);
  const activeFlashes = useStudioStore((s) => s.activeFlashes);

  const seek = useStudioStore((s) => s.seek);
  const setWaterfallLookaheadMs = useStudioStore((s) => s.setWaterfallLookaheadMs);
  const toggleKeyboardVisible = useStudioStore((s) => s.toggleKeyboardVisible);

  const { theme, showDecorations, showTachie, tachieOpacity } = useEffectiveTheme();
  const wf = theme.waterfall;

  const [tachiePulse, setTachiePulse] = useState(false);

  useEffect(() => {
    const hasHot = Object.values(activeFlashes).some(
      (f) => performance.now() - f.triggeredAt < 180
    );
    if (!hasHot) return;
    setTachiePulse(true);
    const timer = window.setTimeout(() => setTachiePulse(false), 180);
    return () => window.clearTimeout(timer);
  }, [activeFlashes]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    let rafId = 0;

    const render = () => {
      const dpr = window.devicePixelRatio || 1;
      const rect = container.getBoundingClientRect();
      const width = Math.max(300, Math.floor(rect.width));
      const height = Math.max(160, Math.floor(rect.height));

      if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
      }

      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const curMs = skyAudioEngine.getCurrentTimeMs();
      const footerH = 30;
      const hitY = height - footerH;
      const laneW = width / 15;
      const pxPerMs = hitY / lookaheadMs;

      // 1. Stage backdrop (solid flat for default, soft vertical pastel gradient for themed packs)
      if (wf.bgTop === wf.bgBottom) {
        ctx.fillStyle = wf.bgTop;
        ctx.fillRect(0, 0, width, height);
      } else {
        const grad = ctx.createLinearGradient(0, 0, 0, hitY);
        grad.addColorStop(0, wf.bgTop);
        grad.addColorStop(1, wf.bgBottom);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, width, height);
      }

      // 2. 15 vertical key lanes + clear Row A / B / C group dividers
      for (let k = 0; k < 15; k++) {
        const x = k * laneW;
        if (isTonicKey(k)) {
          ctx.fillStyle = wf.tonicLaneBg;
          ctx.fillRect(x, 0, laneW, hitY);
        } else if (k % 2 === 1) {
          ctx.fillStyle = wf.oddLaneBg;
          ctx.fillRect(x, 0, laneW, hitY);
        }

        if (k > 0) {
          const isGroupBoundary = k === 5 || k === 10;
          ctx.strokeStyle = isGroupBoundary ? wf.groupDivider : wf.laneDivider;
          ctx.lineWidth = isGroupBoundary ? 1.5 : 1;
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, hitY);
          ctx.stroke();
        }
      }

      // 2b. Optional delicate polka-dot stage wallpaper (low opacity so notes stay crystal clear)
      if (showDecorations && wf.stagePattern === "polka-dots") {
        ctx.fillStyle = "rgba(244, 134, 175, 0.14)";
        const stepX = 36;
        const stepY = 36;
        for (let py = 18; py < hitY - 6; py += stepY) {
          const offset = Math.floor(py / stepY) % 2 === 0 ? 0 : stepX / 2;
          for (let px = 14 + offset; px < width; px += stepX) {
            ctx.beginPath();
            ctx.arc(px, py, 2.2, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      // 3. Horizontal beat & bar gridlines
      const beatMs = 60000 / Math.max(30, sheet.bpm);
      const firstBeatIdx = Math.max(0, Math.floor((curMs - 200) / beatMs));
      const lastBeatIdx = Math.ceil((curMs + lookaheadMs + 200) / beatMs);

      for (let b = firstBeatIdx; b <= lastBeatIdx; b++) {
        const tMs = b * beatMs;
        const y = hitY - (tMs - curMs) * pxPerMs;
        if (y < -4 || y > hitY + 4) continue;
        const isBar = b % 4 === 0;
        ctx.strokeStyle = isBar ? wf.barLine : wf.beatLine;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();

        if (isBar && b > 0) {
          ctx.fillStyle = wf.barNumber;
          ctx.font = "10px ui-monospace, SFMono-Regular, monospace";
          ctx.textAlign = "left";
          ctx.textBaseline = "bottom";
          ctx.fillText(`${Math.floor(b / 4) + 1}`, 6, y - 3);
        }
      }

      // 4. Loop region subtle wash
      if (loopStartMs !== null && loopEndMs !== null && loopEndMs > loopStartMs) {
        const yTop = Math.max(0, hitY - (loopEndMs - curMs) * pxPerMs);
        const yBot = Math.min(hitY, hitY - (loopStartMs - curMs) * pxPerMs);
        if (yBot > yTop) {
          ctx.fillStyle = wf.loopWash;
          ctx.fillRect(0, yTop, width, yBot - yTop);
        }
      }

      // 5. Falling notes (binary search visible slice)
      const notes = sheet.notes;
      const minVis = curMs - 260;
      const maxVis = curMs + lookaheadMs + 180;

      let lo = 0;
      let hi = notes.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (notes[mid].time < minVis) lo = mid + 1;
        else hi = mid;
      }

      const activeHits = new Map<number, { layer: 1 | 2 | 3; intensity: number }>();

      for (let i = lo; i < notes.length; i++) {
        const n = notes[i];
        if (n.time > maxVis) break;
        if (n.layer === 1 && !layer1Enabled) continue;
        if (n.layer >= 2 && !layer2Enabled) continue;

        const dt = n.time - curMs;
        const yBottom = hitY - dt * pxPerMs;
        const blockH = Math.max(16, Math.min(30, (n.durationMs ?? 200) * pxPerMs * 0.5));
        const padX = Math.max(3, laneW * 0.12);
        const x = n.keyIdx * laneW + padX;
        const w = Math.max(10, laneW - padX * 2);
        const y = yBottom - blockH;

        const isMel = n.layer === 1;
        const isStriking = Math.abs(dt) <= 85;

        if (isStriking) {
          const intensity = 1 - Math.abs(dt) / 85;
          const prev = activeHits.get(n.keyIdx);
          if (!prev || intensity > prev.intensity) {
            activeHits.set(n.keyIdx, { layer: n.layer, intensity });
          }
        }

        if (isStriking) {
          ctx.fillStyle = wf.noteStrike;
        } else if (isMel) {
          ctx.fillStyle = isTonicKey(n.keyIdx) ? wf.noteL1Tonic : wf.noteL1;
        } else {
          ctx.fillStyle = wf.noteL2;
        }

        ctx.beginPath();
        ctx.roundRect(x, y, w, blockH, wf.noteRadius);
        ctx.fill();

        if (wf.noteGloss) {
          ctx.fillStyle = wf.noteGloss;
          ctx.beginPath();
          ctx.roundRect(x + 2, y + 1.5, Math.max(4, w - 4), Math.max(3, blockH * 0.28), Math.max(2, wf.noteRadius - 2));
          ctx.fill();
        }

        if (wf.noteBorder) {
          ctx.strokeStyle = wf.noteBorder;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.roundRect(x + 0.5, y + 0.5, w - 1, blockH - 1, wf.noteRadius);
          ctx.stroke();
        }

        // Crisp bottom attack accent line (shows exact hit edge)
        ctx.fillStyle = isStriking ? wf.noteStrikeAttackLine : wf.noteAttackLine;
        ctx.fillRect(x + 3, yBottom - 2, Math.max(2, w - 6), 2);

        // Crisp readable label
        if (w >= 20 && blockH >= 15) {
          ctx.fillStyle = isStriking ? wf.noteStrikeLabel : wf.noteLabel;
          ctx.font = "600 10.5px -apple-system, BlinkMacSystemFont, sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(getKeyLabel(n.keyIdx, notationMode), x + w / 2, y + blockH / 2);
        }
      }

      // 6. Horizontal Hit-Line + per-lane strike bar (+ optional themed heart pop)
      ctx.fillStyle = wf.hitLine;
      ctx.fillRect(0, hitY, width, 1.5);

      for (const [k, hit] of activeHits.entries()) {
        const x = k * laneW + 2;
        const w = laneW - 4;
        ctx.fillStyle = hit.layer === 1 ? wf.hitBarL1 : wf.hitBarL2;
        ctx.fillRect(x, hitY - 2, w, 4);

        if (showDecorations && wf.hitSparkleStyle === "hearts") {
          const cx = (k + 0.5) * laneW;
          const rise = (1 - hit.intensity) * 14;
          ctx.save();
          ctx.globalAlpha = Math.max(0.25, hit.intensity * 0.95);
          ctx.fillStyle = hit.layer === 1 ? "#FF5C97" : "#A87CE8";
          drawMiniHeart(ctx, cx, hitY - 10 - rise, 5.5 + hit.intensity * 2.5);
          ctx.fillStyle = "#FFD35C";
          ctx.beginPath();
          ctx.arc(cx - 8, hitY - 7 - rise * 0.7, 1.8, 0, Math.PI * 2);
          ctx.arc(cx + 8, hitY - 12 - rise * 1.1, 1.6, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      // 7. Lane label footer strip
      ctx.fillStyle = wf.footerBg;
      ctx.fillRect(0, hitY + 1.5, width, footerH - 1.5);

      for (let k = 0; k < 15; k++) {
        const cx = (k + 0.5) * laneW;
        const hit = activeHits.get(k);
        if (hit) {
          ctx.fillStyle = wf.footerHitBg;
          ctx.fillRect(k * laneW, hitY + 2, laneW, footerH - 2);
        }

        ctx.fillStyle = hit
          ? wf.footerHitText
          : isTonicKey(k)
            ? wf.footerTonicText
            : wf.footerText;
        ctx.font = hit
          ? "700 11.5px -apple-system, sans-serif"
          : "500 11px -apple-system, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(getKeyLabel(k, notationMode), cx, hitY + footerH / 2 + 1);
      }

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, [
    sheet,
    notationMode,
    lookaheadMs,
    layer1Enabled,
    layer2Enabled,
    loopStartMs,
    loopEndMs,
    wf,
    showDecorations,
  ]);

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    if (e.ctrlKey) {
      const next = Math.max(900, Math.min(5000, lookaheadMs + Math.sign(e.deltaY) * 200));
      setWaterfallLookaheadMs(next);
    } else {
      const cur = skyAudioEngine.getCurrentTimeMs();
      seek(cur - Math.sign(e.deltaY) * 350);
    }
  };

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const clickY = e.clientY - rect.top;
    const hitY = rect.height - 30;
    if (clickY > hitY) {
      const laneIdx = Math.max(
        0,
        Math.min(14, Math.floor(((e.clientX - rect.left) / rect.width) * 15))
      );
      skyAudioEngine.triggerKeyNow(laneIdx, 1);
      return;
    }
    const pxPerMs = hitY / lookaheadMs;
    const deltaMs = (hitY - clickY) / pxPerMs;
    seek(skyAudioEngine.getCurrentTimeMs() + deltaMs);
  };

  return (
    <div
      ref={containerRef}
      className="relative isolate h-full w-full select-none overflow-hidden bg-[var(--st-bg-base)]"
    >
      <canvas
        ref={canvasRef}
        onWheel={handleWheel}
        onClick={handleClick}
        className="block h-full w-full cursor-pointer"
      />

      {/* Perform Stage Theme Decorations (disabled in Default theme & Edit tab) */}
      {showDecorations && theme.decorations.stageCornerOrnaments && (
        <ThemeStageDecorations stageTag={theme.decorations.stageTag} />
      )}

      {/* Perform Stage Character Art / 立绘 (pointer-events-none, optional opacity/toggle) */}
      {showTachie && theme.tachie && (
        <ThemeStageTachie
          tachie={theme.tachie}
          opacity={tachieOpacity}
          isPlaying={isPlaying}
          pulseActive={tachiePulse}
        />
      )}

      {/* Minimal floating view controls */}
      <div className="absolute right-3 top-2.5 z-20 flex items-center gap-1.5">
        <div className="flex items-center rounded-md border border-[var(--st-border-subtle)] bg-[var(--st-bg-surface)]/95 text-[11px] text-[var(--st-text-secondary)]">
          <button
            type="button"
            onClick={() => setWaterfallLookaheadMs(Math.max(900, lookaheadMs - 300))}
            className="flex h-6 w-6 items-center justify-center hover:text-[var(--st-text-primary)] cursor-pointer"
            title="加快下落速度（缩短视野）"
          >
            <Minus className="h-3 w-3" />
          </button>
          <span
            className="px-1 font-mono text-[10.5px] tabular-nums text-[var(--st-text-body)]"
            title="下落视野时长 (Ctrl+滚轮)"
          >
            {(lookaheadMs / 1000).toFixed(1)}s
          </span>
          <button
            type="button"
            onClick={() => setWaterfallLookaheadMs(Math.min(5000, lookaheadMs + 300))}
            className="flex h-6 w-6 items-center justify-center hover:text-[var(--st-text-primary)] cursor-pointer"
            title="减慢下落速度（加长视野）"
          >
            <Plus className="h-3 w-3" />
          </button>
        </div>

        <button
          type="button"
          onClick={toggleKeyboardVisible}
          className={`inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[11px] transition-colors cursor-pointer ${
            keyboardVisible
              ? "border-[var(--st-border-strong)] bg-[var(--st-bg-active)] text-[var(--st-text-primary)]"
              : "border-[var(--st-border-subtle)] bg-[var(--st-bg-surface)]/95 text-[var(--st-text-secondary)] hover:text-[var(--st-text-primary)]"
          }`}
          title={keyboardVisible ? "隐藏下方 3×5 光遇键盘" : "显示下方 3×5 光遇键盘"}
        >
          <Keyboard className="h-3.5 w-3.5" />
          <span>键盘</span>
        </button>
      </div>
    </div>
  );
};
