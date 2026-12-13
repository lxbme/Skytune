import React, { useEffect, useState } from "react";
import { skyAudioEngine } from "@/audio/audioEngine";
import {
  getKeyLabel,
  getPcKeysForLayout,
  isTonicKey,
  SKY_ABC_LABELS,
  SKY_KEY_SHAPES,
  skyKeyToNoteName,
} from "@/core/skyTheory";
import { useStudioStore } from "@/store/studioStore";
import { KawaiiKeyGlyph, RibbonMiniBow } from "@/themes/ThemeArtwork";
import { useEffectiveTheme } from "@/themes/useEffectiveTheme";

const FLASH_DURATION_MS = 210;

/**
 * Theme-aware 3x5 Sky Instrument Pad.
 * Default theme renders matte hardware pads; imported pastel theme packs can enable
 * candy-rounded pads, vector key glyphs, and side ornaments.
 */
export const SkyKeyboard: React.FC = () => {
  const notationMode = useStudioStore((s) => s.notationMode);
  const pcKeyLayout = useStudioStore((s) => s.pcKeyLayout);
  const pitchLevel = useStudioStore((s) => s.pitchLevel);
  const activeFlashes = useStudioStore((s) => s.activeFlashes);

  const { theme, showDecorations } = useEffectiveTheme();
  const kb = theme.keyboard;
  const useKawaiiGlyphs = theme.buttonLogos.keyGlyphStyle === "kawaii-glyphs";

  const [nowTick, setNowTick] = useState<number>(() => performance.now());
  const [hoveredKey, setHoveredKey] = useState<number | null>(null);

  useEffect(() => {
    const hasAny = Object.values(activeFlashes).some(
      (f) => performance.now() - f.triggeredAt < FLASH_DURATION_MS
    );
    if (!hasAny) return;
    let raf = 0;
    const step = () => {
      const t = performance.now();
      setNowTick(t);
      const stillHot = Object.values(useStudioStore.getState().activeFlashes).some(
        (f) => t - f.triggeredAt < FLASH_DURATION_MS
      );
      if (stillHot) raf = window.requestAnimationFrame(step);
    };
    raf = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(raf);
  }, [activeFlashes]);

  const pcKeys = getPcKeysForLayout(pcKeyLayout);

  return (
    <div
      className="relative flex items-center justify-center border-t px-4 py-2.5 select-none transition-colors duration-200"
      style={{
        backgroundColor: kb.containerBg,
        borderColor: kb.containerBorder,
      }}
    >
      {/* Subtle flanking ribbon motifs for themed stages */}
      {showDecorations && theme.decorations.keyboardFrameOrnaments && (
        <div
          className="pointer-events-none mr-4 hidden flex-col items-center gap-1.5 opacity-80 xl:flex"
          aria-hidden="true"
        >
          <RibbonMiniBow className="h-4 w-5" />
          <span className="text-[11px] font-medium text-[var(--st-accent-l1)]">♪</span>
        </div>
      )}

      <div className="grid w-full max-w-[540px] grid-cols-5 gap-1.5">
        {Array.from({ length: 15 }, (_, k) => {
          const flash = activeFlashes[k];
          const age = flash ? nowTick - flash.triggeredAt : 9999;
          const isHot = age < FLASH_DURATION_MS;
          const isMel = flash?.layer === 1;
          const root = isTonicKey(k);
          const shape = SKY_KEY_SHAPES[k];
          const isHovered = hoveredKey === k;

          let bg = root ? kb.tonicBg : kb.keyBg;
          let border = root ? kb.tonicBorder : kb.keyBorder;
          let text = root ? kb.tonicText : kb.keyText;
          let subText = kb.keySubText;

          if (isHot) {
            bg = isMel ? kb.activeL1Bg : kb.activeL2Bg;
            border = isMel ? kb.activeL1Border : kb.activeL2Border;
            text = isMel ? kb.activeL1Text : kb.activeL2Text;
            subText = isMel ? kb.activeL1SubText : kb.activeL2SubText;
          } else if (isHovered) {
            bg = root ? kb.tonicHoverBg : kb.keyHoverBg;
            border = root ? kb.tonicHoverBorder : kb.keyHoverBorder;
          }

          return (
            <button
              key={k}
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                skyAudioEngine.triggerKeyNow(k, 1);
              }}
              onMouseEnter={() => setHoveredKey(k)}
              onMouseLeave={() => setHoveredKey((prev) => (prev === k ? null : prev))}
              className={`relative flex h-[46px] flex-col items-center justify-center overflow-hidden border transition-all duration-75 cursor-pointer ${kb.keyRadius} ${
                isHot ? "translate-y-[1px]" : ""
              }`}
              style={{
                backgroundColor: bg,
                borderColor: border,
                color: text,
                boxShadow: isHot ? "none" : kb.keyShadow,
              }}
              title={`${SKY_ABC_LABELS[k]} · ${skyKeyToNoteName(k, pitchLevel)} · 键盘 ${pcKeys[k].toUpperCase()}`}
            >
              {/* Clean 2px top accent bar for Tonic Do keys */}
              {root && !isHot && (
                <span
                  className="pointer-events-none absolute inset-x-0 top-0 h-[2.5px]"
                  style={{ backgroundColor: kb.tonicTopBar }}
                />
              )}

              {/* Key shape glyph (original geometric symbol vs themed vector glyph preset) */}
              <span
                className="pointer-events-none absolute right-1.5 top-1 flex items-center justify-center text-[8px]"
                style={{ color: isHot ? subText : kb.keyGlyphText }}
              >
                {useKawaiiGlyphs ? (
                  <KawaiiKeyGlyph shape={shape} isHot={isHot} />
                ) : shape === "diamond-square" ? (
                  "❖"
                ) : shape === "circle" ? (
                  "○"
                ) : (
                  "◇"
                )}
              </span>

              <span className="text-[14px] font-semibold leading-none">
                {getKeyLabel(k, notationMode)}
              </span>
              <span
                className="mt-1 font-mono text-[9.5px] leading-none"
                style={{ color: subText }}
              >
                {SKY_ABC_LABELS[k]} · {pcKeys[k].toUpperCase()}
              </span>
            </button>
          );
        })}
      </div>

      {showDecorations && theme.decorations.keyboardFrameOrnaments && (
        <div
          className="pointer-events-none ml-4 hidden flex-col items-center gap-1.5 opacity-80 xl:flex"
          aria-hidden="true"
        >
          <span className="text-[11px] font-medium text-[var(--st-accent-tonic)]">✿</span>
          <RibbonMiniBow className="h-4 w-5" />
        </div>
      )}
    </div>
  );
};
