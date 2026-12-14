import React, { useEffect, useState } from "react";
import { Copy, Minus, Pin, PinOff, Square, X } from "lucide-react";
import {
  closeWindow,
  isTauriRuntime,
  isWindowMaximized,
  minimizeWindow,
  setAlwaysOnTop,
  startWindowDragging,
  subscribeWindowResized,
  toggleMaximizeWindow,
} from "@/bridge/platform";
import { useStudioStore } from "@/store/studioStore";
import { RibbonEarsBrandLogo, RibbonMiniBow } from "@/themes/ThemeArtwork";
import { useEffectiveTheme } from "@/themes/useEffectiveTheme";

interface WindowTitleBarProps {
  onMaximizedChange?: (maximized: boolean) => void;
}

/**
 * Custom internal Tauri desktop Titlebar (replaces native Windows titlebar).
 * Fully integrated into the Theme Pack system:
 * - Perform tab: adopts the active theme pack (including imported custom titlebar styles)
 * - Edit tab: automatically reverts to restrained, professional Studio Dark chrome
 */
export const WindowTitleBar: React.FC<WindowTitleBarProps> = ({ onMaximizedChange }) => {
  const sheetName = useStudioStore((s) => s.sheet.name);
  const isDirty = useStudioStore((s) => s.isDirty);
  const alwaysOnTop = useStudioStore((s) => s.alwaysOnTop);
  const setAlwaysOnTopState = useStudioStore((s) => s.setAlwaysOnTopState);

  const { theme, showDecorations } = useEffectiveTheme();
  const tb = theme.titlebar;

  const [maximized, setMaximized] = useState(false);
  const [hoveredBtn, setHoveredBtn] = useState<"pin" | "min" | "max" | "close" | null>(null);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let active = true;
    let unlisten: (() => void) | null = null;

    const syncMax = async () => {
      const m = await isWindowMaximized();
      if (active) {
        setMaximized(m);
        onMaximizedChange?.(m);
      }
    };

    void syncMax();
    void subscribeWindowResized(() => {
      void syncMax();
    }).then((fn) => {
      if (active) unlisten = fn;
      else fn();
    });

    return () => {
      active = false;
      if (unlisten) unlisten();
    };
  }, [onMaximizedChange]);

  const handleTogglePin = async () => {
    const next = !alwaysOnTop;
    const ok = await setAlwaysOnTop(next);
    if (ok) setAlwaysOnTopState(next);
  };

  const handleToggleMax = async () => {
    const next = await toggleMaximizeWindow();
    setMaximized(next);
    onMaximizedChange?.(next);
  };

  const handleDragMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if (e.detail === 2) {
      void handleToggleMax();
      return;
    }
    void startWindowDragging();
  };

  const isRibbonBrand = tb.brandStyle === "ribbon";

  return (
    <div
      className="relative z-40 flex h-8 shrink-0 items-center justify-between border-b select-none transition-colors duration-200"
      style={{
        backgroundColor: tb.bg,
        backgroundImage: tb.bgGradient ?? undefined,
        borderColor: tb.borderBottom,
      }}
    >
      {/* Draggable Title Strip (left + center) */}
      <div
        data-tauri-drag-region
        onMouseDown={handleDragMouseDown}
        className="flex h-full min-w-0 flex-1 items-center gap-2 pl-2.5 pr-3"
      >
        <div className="pointer-events-none flex min-w-0 items-center gap-1.5">
          {isRibbonBrand ? (
            <RibbonEarsBrandLogo className="h-4 w-4 shrink-0" />
          ) : (
            <img
              src="/app-icon.png"
              alt=""
              className="h-4 w-4 shrink-0 object-contain"
              draggable={false}
            />
          )}

          <span
            className="shrink-0 text-[11.5px] font-semibold tracking-tight"
            style={{ color: tb.titleColor }}
          >
            Sky-Tune Studio
          </span>

          {showDecorations && tb.accentTag && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--st-border-subtle)] bg-[var(--st-bg-elevated)]/85 px-2 py-[1px] text-[10px] font-medium text-[var(--st-accent-l1-text)]">
              <RibbonMiniBow className="h-2.5 w-3.5 shrink-0" />
              <span>{tb.accentTag}</span>
            </span>
          )}

          <span className="text-[11px] opacity-40" style={{ color: tb.subtitleColor }}>
            —
          </span>

          <span
            className="truncate text-[11px]"
            style={{ color: tb.subtitleColor }}
            title={sheetName}
          >
            {sheetName}
          </span>

          {isDirty && (
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--st-accent-tonic)]"
              title="有未保存的编辑更改"
            />
          )}
        </div>
      </div>

      {/* Right Window Controls (Pin + Minimize / Maximize-Restore / Close) */}
      <div className="flex h-full shrink-0 items-center">
        <button
          type="button"
          onClick={() => void handleTogglePin()}
          onMouseEnter={() => setHoveredBtn("pin")}
          onMouseLeave={() => setHoveredBtn((p) => (p === "pin" ? null : p))}
          className="flex h-8 w-9 items-center justify-center transition-colors cursor-pointer"
          style={{
            color: alwaysOnTop
              ? "var(--st-accent-l1)"
              : hoveredBtn === "pin"
                ? tb.controlHoverText
                : tb.controlText,
            backgroundColor:
              hoveredBtn === "pin"
                ? tb.controlHoverBg
                : alwaysOnTop
                  ? "var(--st-accent-l1-soft)"
                  : "transparent",
          }}
          title={alwaysOnTop ? "取消窗口置顶" : "窗口置顶（覆盖于游戏上方）"}
          aria-label={alwaysOnTop ? "取消窗口置顶" : "窗口置顶"}
        >
          {alwaysOnTop ? <Pin className="h-3.5 w-3.5" /> : <PinOff className="h-3.5 w-3.5" />}
        </button>

        <div
          className="mx-0.5 h-3.5 w-px opacity-70"
          style={{ backgroundColor: tb.borderBottom }}
        />

        <button
          type="button"
          onClick={() => void minimizeWindow()}
          onMouseEnter={() => setHoveredBtn("min")}
          onMouseLeave={() => setHoveredBtn((p) => (p === "min" ? null : p))}
          className="flex h-8 w-10 items-center justify-center transition-colors cursor-pointer"
          style={{
            color: hoveredBtn === "min" ? tb.controlHoverText : tb.controlText,
            backgroundColor: hoveredBtn === "min" ? tb.controlHoverBg : "transparent",
          }}
          title="最小化"
          aria-label="最小化"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => void handleToggleMax()}
          onMouseEnter={() => setHoveredBtn("max")}
          onMouseLeave={() => setHoveredBtn((p) => (p === "max" ? null : p))}
          className="flex h-8 w-10 items-center justify-center transition-colors cursor-pointer"
          style={{
            color: hoveredBtn === "max" ? tb.controlHoverText : tb.controlText,
            backgroundColor: hoveredBtn === "max" ? tb.controlHoverBg : "transparent",
          }}
          title={maximized ? "还原窗口" : "最大化"}
          aria-label={maximized ? "还原窗口" : "最大化"}
        >
          {maximized ? (
            <Copy className="h-3 w-3 rotate-90" />
          ) : (
            <Square className="h-3 w-3" />
          )}
        </button>

        <button
          type="button"
          onClick={() => void closeWindow()}
          onMouseEnter={() => setHoveredBtn("close")}
          onMouseLeave={() => setHoveredBtn((p) => (p === "close" ? null : p))}
          className="flex h-8 w-10 items-center justify-center transition-colors cursor-pointer"
          style={{
            color: hoveredBtn === "close" ? tb.closeHoverText : tb.controlText,
            backgroundColor: hoveredBtn === "close" ? tb.closeHoverBg : "transparent",
          }}
          title="关闭"
          aria-label="关闭"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};
