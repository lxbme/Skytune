import React from "react";
import { KeyShape } from "@/core/skyTheory";
import { ThemeTachieConfig } from "@/themes/types";

/**
 * Pastel ribbon-ears brand emblem preset for imported kawaii/pastel theme packs.
 */
export const RibbonEarsBrandLogo: React.FC<{ className?: string }> = ({
  className = "h-5 w-5",
}) => (
  <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
    <path
      d="M11.5 14C9.2 8.2 9.2 3.8 11.7 3.2C14.1 2.6 15.4 7.5 15 13.5"
      fill="#FFA6C4"
      stroke="#5C3644"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M19.5 13.5C20.4 7.8 22.8 4.4 25.1 5.5C27.2 6.5 25.4 10.6 21.8 14.2"
      fill="#FFA6C4"
      stroke="#5C3644"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M15.6 18.2C11.4 13.8 5.2 14.3 4.8 18.8C4.4 23.2 10.4 24.4 15.4 20.6"
      fill="#F472A1"
      stroke="#5C3644"
      strokeWidth="1.6"
      strokeLinejoin="round"
    />
    <path
      d="M16.4 18.2C20.6 13.8 26.8 14.3 27.2 18.8C27.6 23.2 21.6 24.4 16.6 20.6"
      fill="#F472A1"
      stroke="#5C3644"
      strokeWidth="1.6"
      strokeLinejoin="round"
    />
    <path
      d="M13.8 21.5L10.2 27.5L13.5 26.2L15.4 28.4L16.2 22.3"
      fill="#FF98BC"
      stroke="#5C3644"
      strokeWidth="1.4"
      strokeLinejoin="round"
    />
    <path
      d="M18.2 21.5L21.8 27.5L18.5 26.2L16.6 28.4L15.8 22.3"
      fill="#FF98BC"
      stroke="#5C3644"
      strokeWidth="1.4"
      strokeLinejoin="round"
    />
    <circle cx="16" cy="16.4" r="2.1" fill="#FFFFFF" stroke="#5C3644" strokeWidth="1.1" />
    <circle cx="19" cy="18.3" r="2.1" fill="#FFFFFF" stroke="#5C3644" strokeWidth="1.1" />
    <circle cx="17.8" cy="21.5" r="2.1" fill="#FFFFFF" stroke="#5C3644" strokeWidth="1.1" />
    <circle cx="14.2" cy="21.5" r="2.1" fill="#FFFFFF" stroke="#5C3644" strokeWidth="1.1" />
    <circle cx="13" cy="18.3" r="2.1" fill="#FFFFFF" stroke="#5C3644" strokeWidth="1.1" />
    <circle cx="16" cy="19.1" r="2.2" fill="#FFD35C" stroke="#5C3644" strokeWidth="1.2" />
  </svg>
);

/**
 * Cute micro-icon badge preset for the 15 Sky keyboard pads:
 * - Tonic Do (diamond-square): Daisy flower
 * - Circle keys: Ribbon Bow
 * - Diamond keys: Heart
 */
export const KawaiiKeyGlyph: React.FC<{
  shape: KeyShape;
  isHot: boolean;
}> = ({ shape, isHot }) => {
  if (shape === "diamond-square") {
    return (
      <svg viewBox="0 0 16 16" className="h-3 w-3" fill="none" aria-hidden="true">
        <circle cx="8" cy="3.6" r="2.2" fill={isHot ? "#FFFFFF" : "#FFFDF7"} stroke={isHot ? "#C93B6E" : "#D49A3A"} strokeWidth="0.9" />
        <circle cx="12.1" cy="6.6" r="2.2" fill={isHot ? "#FFFFFF" : "#FFFDF7"} stroke={isHot ? "#C93B6E" : "#D49A3A"} strokeWidth="0.9" />
        <circle cx="10.5" cy="11.4" r="2.2" fill={isHot ? "#FFFFFF" : "#FFFDF7"} stroke={isHot ? "#C93B6E" : "#D49A3A"} strokeWidth="0.9" />
        <circle cx="5.5" cy="11.4" r="2.2" fill={isHot ? "#FFFFFF" : "#FFFDF7"} stroke={isHot ? "#C93B6E" : "#D49A3A"} strokeWidth="0.9" />
        <circle cx="3.9" cy="6.6" r="2.2" fill={isHot ? "#FFFFFF" : "#FFFDF7"} stroke={isHot ? "#C93B6E" : "#D49A3A"} strokeWidth="0.9" />
        <circle cx="8" cy="7.8" r="2.3" fill={isHot ? "#FFE169" : "#F7BE46"} />
      </svg>
    );
  }

  if (shape === "circle") {
    return (
      <svg viewBox="0 0 16 16" className="h-3 w-3" fill="none" aria-hidden="true">
        <path
          d="M7.6 8C5.4 5.4 2 5.7 2 8.2C2 10.6 5.4 10.9 7.6 8.6"
          fill={isHot ? "rgba(255,255,255,0.9)" : "#F68FB4"}
        />
        <path
          d="M8.4 8C10.6 5.4 14 5.7 14 8.2C14 10.6 10.6 10.9 8.4 8.6"
          fill={isHot ? "rgba(255,255,255,0.9)" : "#F68FB4"}
        />
        <circle cx="8" cy="8.2" r="1.7" fill={isHot ? "#FFE3EE" : "#E84C82"} />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 16 16" className="h-2.5 w-2.5" fill="none" aria-hidden="true">
      <path
        d="M8 13.4C8 13.4 2.5 9.8 2.5 5.9C2.5 3.9 4.1 2.6 5.8 2.6C6.9 2.6 7.6 3.2 8 4C8.4 3.2 9.1 2.6 10.2 2.6C11.9 2.6 13.5 3.9 13.5 5.9C13.5 9.8 8 13.4 8 13.4Z"
        fill={isHot ? "rgba(255,255,255,0.92)" : "#F29BC0"}
      />
    </svg>
  );
};

/**
 * Tiny ribbon bow accent preset for buttons, active track rows, and headers.
 */
export const RibbonMiniBow: React.FC<{ className?: string }> = ({ className = "h-3.5 w-3.5" }) => (
  <svg viewBox="0 0 20 14" fill="none" className={className} aria-hidden="true">
    <path
      d="M9.4 7C6.4 2.6 1.8 3.2 1.8 7C1.8 10.8 6.4 11.4 9.4 7Z"
      fill="#F472A1"
      stroke="#5C3644"
      strokeWidth="1.2"
      strokeLinejoin="round"
    />
    <path
      d="M10.6 7C13.6 2.6 18.2 3.2 18.2 7C18.2 10.8 13.6 11.4 10.6 7Z"
      fill="#F472A1"
      stroke="#5C3644"
      strokeWidth="1.2"
      strokeLinejoin="round"
    />
    <circle cx="10" cy="7" r="2.3" fill="#FFD35C" stroke="#5C3644" strokeWidth="1.1" />
  </svg>
);

/**
 * Ear-crown ornament sitting atop the Play/Pause button in PlayerDock.
 */
export const PlayButtonEarCrown: React.FC = () => (
  <svg
    viewBox="0 0 36 14"
    fill="none"
    className="pointer-events-none absolute -top-[9px] left-1/2 h-3.5 w-9 -translate-x-1/2"
    aria-hidden="true"
  >
    <path
      d="M11 13C8.5 7 9.5 1.5 12.2 1.5C14.7 1.5 15.2 6.8 15 12.5"
      fill="#FFA6C4"
      stroke="#5C3644"
      strokeWidth="1.4"
      strokeLinecap="round"
    />
    <path
      d="M21 12.5C21.5 6.8 23.6 2.8 26.2 4C28.5 5 26.4 9.5 23.5 13"
      fill="#FFA6C4"
      stroke="#5C3644"
      strokeWidth="1.4"
      strokeLinecap="round"
    />
    <circle cx="18" cy="11.2" r="2.4" fill="#FFD35C" stroke="#5C3644" strokeWidth="1.2" />
  </svg>
);

/**
 * Delicate scalloped trim for themed TopBar / PlayerDock borders.
 */
export const ThemeScallopTrim: React.FC<{ position?: "top" | "bottom" }> = ({
  position = "bottom",
}) => (
  <div
    className={`pointer-events-none absolute inset-x-0 z-10 h-[4px] overflow-hidden opacity-85 ${
      position === "bottom" ? "-bottom-[2px]" : "-top-[2px]"
    }`}
    aria-hidden="true"
  >
    <div
      className="h-full w-full"
      style={{
        backgroundImage:
          "radial-gradient(circle at 6px 2px, var(--st-accent-l1) 1.6px, transparent 1.9px)",
        backgroundSize: "12px 4px",
        backgroundRepeat: "repeat-x",
      }}
    />
  </div>
);

/**
 * Subtle decorative corner accents on the Perform Waterfall Stage.
 */
export const ThemeStageDecorations: React.FC<{ stageTag?: string | null }> = ({ stageTag }) => (
  <>
    {stageTag && (
      <div className="pointer-events-none absolute left-3 top-2.5 z-10 flex items-center gap-1.5 rounded-full border border-[var(--st-border-subtle)] bg-[var(--st-bg-elevated)]/90 px-2.5 py-0.5 text-[10.5px] font-medium text-[var(--st-accent-l1-text)] shadow-xs backdrop-blur-[2px]">
        <RibbonMiniBow className="h-3 w-4 shrink-0" />
        <span>{stageTag}</span>
        <span className="text-[var(--st-accent-l1)]">♪</span>
      </div>
    )}

    <svg
      viewBox="0 0 64 96"
      fill="none"
      className="pointer-events-none absolute bottom-10 left-3 z-10 h-20 w-14 opacity-55"
      aria-hidden="true"
    >
      <path
        d="M16 64C16 64 8 58.6 8 53.2C8 50.2 10.3 48.2 12.8 48.2C14.3 48.2 15.4 49 16 50.2C16.6 49 17.7 48.2 19.2 48.2C21.7 48.2 24 50.2 24 53.2C24 58.6 16 64 16 64Z"
        fill="var(--st-accent-l1)"
        fillOpacity="0.45"
      />
      <path
        d="M42 28L44 21L46 28L53 30L46 32L44 39L42 32L35 30L42 28Z"
        fill="var(--st-accent-tonic)"
        fillOpacity="0.7"
      />
      <circle cx="24" cy="22" r="3" fill="var(--st-accent-l2)" fillOpacity="0.5" />
      <circle cx="48" cy="70" r="2.5" fill="var(--st-accent-l1)" fillOpacity="0.55" />
    </svg>
  </>
);

/**
 * Reactive Stage Character Art (立绘) rendered inside the Perform Waterfall Stage.
 * Pointer-events-none so scrubbing & clicking lanes is never blocked.
 */
export const ThemeStageTachie: React.FC<{
  tachie: ThemeTachieConfig;
  opacity: number;
  isPlaying: boolean;
  pulseActive: boolean;
}> = ({ tachie, opacity, isPlaying, pulseActive }) => {
  return (
    <div
      className="pointer-events-none absolute bottom-[34px] right-3 z-10 flex flex-col items-end select-none transition-opacity duration-200"
      style={{ opacity }}
      aria-hidden="true"
    >
      <div className="relative">
        <div
          className="absolute inset-x-2 bottom-1 h-10 rounded-full blur-md"
          style={{
            background:
              "radial-gradient(ellipse at center, var(--st-accent-l1-soft) 0%, transparent 75%)",
          }}
        />
        <img
          src={tachie.imageUrl}
          alt={tachie.name}
          draggable={false}
          className={`relative h-[168px] w-auto object-contain drop-shadow-[0_6px_14px_rgba(0,0,0,0.16)] transition-transform duration-150 sm:h-[208px] lg:h-[246px] ${
            isPlaying ? "theme-tachie-playing" : "theme-tachie-idle"
          } ${pulseActive && tachie.reactiveBounce ? "-translate-y-1 scale-[1.025]" : ""}`}
        />
      </div>
    </div>
  );
};

/**
 * Peeking Chibi Mascot card for the AutoPlayPanel when provided by an imported theme pack.
 */
export const ThemePanelMascot: React.FC<{
  chibiUrl: string;
  name: string;
  statusText: string;
}> = ({ chibiUrl, name, statusText }) => (
  <div className="relative mx-3 mb-2.5 mt-1 overflow-visible rounded-xl border border-[var(--st-border-subtle)] bg-[var(--st-bg-elevated)] px-3 py-2 shadow-xs">
    <div className="flex items-center gap-2.5">
      <img
        src={chibiUrl}
        alt={name}
        draggable={false}
        className="-my-3 -ml-1 h-14 w-auto shrink-0 object-contain drop-shadow-[0_3px_6px_rgba(0,0,0,0.14)]"
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1 text-[10.5px] font-semibold text-[var(--st-accent-l1-text)]">
          <span className="truncate">{name}</span>
          <span className="text-[var(--st-accent-tonic)]">✿</span>
        </div>
        <div className="mt-0.5 truncate text-[10.5px] text-[var(--st-text-secondary)]">
          {statusText}
        </div>
      </div>
    </div>
  </div>
);
