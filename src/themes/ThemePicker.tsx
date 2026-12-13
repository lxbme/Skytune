import React, { useEffect, useRef, useState } from "react";
import { Check, Eye, EyeOff, FolderPlus, Palette, Sparkles, Trash2, X } from "lucide-react";
import { pickThemePackFile } from "@/bridge/platform";
import { useStudioStore } from "@/store/studioStore";
import { listAllThemePacks } from "@/themes";
import { RibbonEarsBrandLogo, RibbonMiniBow } from "@/themes/ThemeArtwork";
import { useEffectiveTheme } from "@/themes/useEffectiveTheme";

/**
 * Perform-only Theme Pack Picker Popover mounted in TopBar.
 * Supports switching built-in / user-imported theme packs, importing `.skytune-theme.json`
 * files, removing imported packs, and toggling stage decorations & tachie visibility/opacity.
 */
export const ThemePicker: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  const performThemeId = useStudioStore((s) => s.performThemeId);
  const customThemes = useStudioStore((s) => s.customThemes);
  const themeShowTachie = useStudioStore((s) => s.themeShowTachie);
  const themeShowDecorations = useStudioStore((s) => s.themeShowDecorations);
  const themeTachieOpacity = useStudioStore((s) => s.themeTachieOpacity);

  const setPerformThemeId = useStudioStore((s) => s.setPerformThemeId);
  const setThemeShowTachie = useStudioStore((s) => s.setThemeShowTachie);
  const setThemeShowDecorations = useStudioStore((s) => s.setThemeShowDecorations);
  const setThemeTachieOpacity = useStudioStore((s) => s.setThemeTachieOpacity);
  const importThemePackFromJson = useStudioStore((s) => s.importThemePackFromJson);
  const removeCustomTheme = useStudioStore((s) => s.removeCustomTheme);
  const setToast = useStudioStore((s) => s.setToast);

  const { theme, isThemed } = useEffectiveTheme();
  const allPacks = listAllThemePacks(customThemes);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener("mousedown", onMouseDown);
    return () => window.removeEventListener("mousedown", onMouseDown);
  }, [open]);

  const handleImportTheme = async () => {
    setImporting(true);
    try {
      const picked = await pickThemePackFile();
      if (!picked) return;
      const fallbackName = picked.name.replace(/(\.skytune-theme)?\.json$/i, "");
      const pack = await importThemePackFromJson(picked.text, fallbackName);
      setToast(`已导入并应用主题包：${pack.name}`);
    } catch (err) {
      setToast(`主题包导入失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setImporting(false);
    }
  };

  const handleRemoveTheme = async (e: React.MouseEvent, id: string, name: string) => {
    e.stopPropagation();
    try {
      await removeCustomTheme(id);
      setToast(`已移除主题包：${name}`);
    } catch (err) {
      setToast(`移除主题包失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-[11px] font-medium transition-colors cursor-pointer ${
          open || isThemed
            ? "border-[var(--st-accent-l1-border)] bg-[var(--st-accent-l1-soft)] text-[var(--st-accent-l1-text)]"
            : "border-[var(--st-border-subtle)] bg-[var(--st-bg-elevated)] text-[var(--st-text-secondary)] hover:bg-[var(--st-bg-hover)] hover:text-[var(--st-text-primary)]"
        }`}
        title="切换或导入演奏主题包（仅作用于演奏页，编辑页保持专业暗色）"
      >
        {theme.buttonLogos.brandLogo === "ribbon-ears" ? (
          <RibbonMiniBow className="h-3.5 w-4 shrink-0" />
        ) : (
          <Palette className="h-3.5 w-3.5" />
        )}
        <span className="hidden sm:inline">
          {theme.isDefault ? "主题包" : theme.name}
        </span>
      </button>

      {open && (
        <div className="absolute right-0 top-9 z-50 w-[320px] rounded-xl border border-[var(--st-border-strong)] bg-[var(--st-bg-elevated)] p-3 text-[11px] text-[var(--st-text-primary)] shadow-xl">
          {/* Header */}
          <div className="flex items-center justify-between border-b border-[var(--st-border-divider)] pb-2">
            <div className="flex items-center gap-1.5">
              {theme.buttonLogos.brandLogo === "ribbon-ears" ? (
                <RibbonEarsBrandLogo className="h-4 w-4" />
              ) : (
                <Palette className="h-3.5 w-3.5 text-[var(--st-accent-l1)]" />
              )}
              <span className="text-[12px] font-semibold">演奏主题包</span>
              <span className="rounded-full bg-[var(--st-bg-active)] px-1.5 py-0.5 text-[9.5px] font-medium text-[var(--st-text-secondary)]">
                仅演奏页生效
              </span>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded p-0.5 text-[var(--st-text-muted)] hover:bg-[var(--st-bg-hover)] hover:text-[var(--st-text-primary)] cursor-pointer"
              aria-label="关闭主题选择器"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Theme Pack Cards */}
          <div className="mt-2.5 max-h-[260px] space-y-2 overflow-y-auto pr-0.5">
            {allPacks.map((pack) => {
              const selected = performThemeId === pack.id;
              return (
                <div
                  key={pack.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    setPerformThemeId(pack.id);
                    setToast(`已切换演奏主题：${pack.name}`);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setPerformThemeId(pack.id);
                      setToast(`已切换演奏主题：${pack.name}`);
                    }
                  }}
                  className={`group flex w-full items-start gap-2.5 rounded-lg border p-2.5 text-left transition-all cursor-pointer ${
                    selected
                      ? "border-[var(--st-accent-l1)] bg-[var(--st-accent-l1-soft)]"
                      : "border-[var(--st-border-subtle)] bg-[var(--st-bg-input)] hover:border-[var(--st-border-strong)] hover:bg-[var(--st-bg-hover)]"
                  }`}
                >
                  {/* Preview Thumbnail */}
                  <div
                    className="relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg border"
                    style={{
                      backgroundColor: pack.previewSwatches[0],
                      borderColor: pack.previewSwatches[1],
                    }}
                  >
                    {pack.tachie?.chibiUrl || pack.tachie?.imageUrl ? (
                      <img
                        src={pack.tachie.chibiUrl || pack.tachie.imageUrl}
                        alt={pack.name}
                        className="h-10 w-10 object-contain"
                      />
                    ) : (
                      <div className="grid grid-cols-2 gap-1">
                        {pack.previewSwatches.map((swatch, idx) => (
                          <span
                            key={idx}
                            className="h-3 w-3 rounded-[3px] border border-white/15"
                            style={{ backgroundColor: swatch }}
                          />
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Pack Info */}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span className="truncate text-[12px] font-semibold text-[var(--st-text-primary)]">
                          {pack.name}
                        </span>
                        <span
                          className="shrink-0 rounded px-1.5 py-0.5 text-[9.5px] font-medium"
                          style={{
                            backgroundColor: pack.cssVars["--st-accent-l1-soft"],
                            color: pack.cssVars["--st-accent-l1-text"],
                          }}
                        >
                          {pack.badge}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {!pack.isDefault && (
                          <button
                            type="button"
                            onClick={(e) => void handleRemoveTheme(e, pack.id, pack.name)}
                            className="flex h-5 w-5 items-center justify-center rounded text-[var(--st-text-muted)] hover:bg-[var(--st-status-danger-soft)] hover:text-[var(--st-status-danger)] cursor-pointer"
                            title="移除该导入的主题包"
                            aria-label={`移除主题包 ${pack.name}`}
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                        {selected && (
                          <span className="flex h-4 w-4 items-center justify-center rounded-full bg-[var(--st-accent-l1)] text-white">
                            <Check className="h-2.5 w-2.5" />
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="mt-0.5 text-[10.5px] text-[var(--st-text-secondary)]">
                      {pack.subtitle}
                    </div>
                    <p className="mt-1 line-clamp-2 text-[10px] leading-relaxed text-[var(--st-text-muted)]">
                      {pack.description}
                    </p>
                    <div className="mt-1.5 flex items-center gap-1">
                      {pack.previewSwatches.map((color, idx) => (
                        <span
                          key={idx}
                          className="h-2.5 w-5 rounded-full border border-black/15"
                          style={{ backgroundColor: color }}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Import Theme Pack CTA */}
          <div className="mt-2.5">
            <button
              type="button"
              disabled={importing}
              onClick={() => void handleImportTheme()}
              className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-[var(--st-border-strong)] bg-[var(--st-bg-input)] text-[11px] font-medium text-[var(--st-text-body)] hover:border-[var(--st-accent-l1)] hover:bg-[var(--st-bg-hover)] hover:text-[var(--st-text-primary)] disabled:opacity-50 transition-colors cursor-pointer"
            >
              <FolderPlus className="h-3.5 w-3.5 text-[var(--st-accent-l1)]" />
              <span>{importing ? "导入中..." : "导入主题包 (.skytune-theme.json)"}</span>
            </button>
          </div>

          {/* Theme Pack Feature Toggles (when an imported rich theme pack is active) */}
          {!theme.isDefault && (
            <div className="mt-3 space-y-2 border-t border-[var(--st-border-divider)] pt-2.5">
              {theme.decorations.variant !== "none" && (
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--st-text-body)]">
                    <Sparkles className="h-3 w-3 text-[var(--st-accent-l1)]" />
                    舞台装饰与徽章
                  </span>
                  <button
                    type="button"
                    onClick={() => setThemeShowDecorations(!themeShowDecorations)}
                    className={`rounded-md border px-2 py-0.5 text-[10.5px] font-medium transition-colors cursor-pointer ${
                      themeShowDecorations
                        ? "border-[var(--st-accent-l1-border)] bg-[var(--st-accent-l1-soft)] text-[var(--st-accent-l1-text)]"
                        : "border-[var(--st-border-subtle)] bg-[var(--st-bg-input)] text-[var(--st-text-muted)]"
                    }`}
                  >
                    {themeShowDecorations ? "已开启" : "已隐藏"}
                  </button>
                </div>
              )}

              {theme.tachie && (
                <>
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--st-text-body)]">
                      {themeShowTachie ? (
                        <Eye className="h-3 w-3 text-[var(--st-accent-l1)]" />
                      ) : (
                        <EyeOff className="h-3 w-3 text-[var(--st-text-muted)]" />
                      )}
                      演奏舞台立绘
                    </span>
                    <button
                      type="button"
                      onClick={() => setThemeShowTachie(!themeShowTachie)}
                      className={`rounded-md border px-2 py-0.5 text-[10.5px] font-medium transition-colors cursor-pointer ${
                        themeShowTachie
                          ? "border-[var(--st-accent-l1-border)] bg-[var(--st-accent-l1-soft)] text-[var(--st-accent-l1-text)]"
                          : "border-[var(--st-border-subtle)] bg-[var(--st-bg-input)] text-[var(--st-text-muted)]"
                      }`}
                    >
                      {themeShowTachie ? "展示中" : "已隐藏"}
                    </button>
                  </div>

                  {themeShowTachie && (
                    <label className="flex flex-col gap-1 pt-0.5">
                      <div className="flex items-center justify-between text-[10.5px] text-[var(--st-text-secondary)]">
                        <span>立绘透明度</span>
                        <span className="font-mono tabular-nums text-[var(--st-text-body)]">
                          {Math.round(themeTachieOpacity * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.25}
                        max={1}
                        step={0.05}
                        value={themeTachieOpacity}
                        onChange={(e) => setThemeTachieOpacity(parseFloat(e.target.value))}
                        className="studio-slider w-full"
                      />
                    </label>
                  )}
                </>
              )}
            </div>
          )}

          {/* Edit tab professional isolation note */}
          <div className="mt-2.5 rounded-md bg-[var(--st-bg-input)] px-2.5 py-1.5 text-[10px] leading-relaxed text-[var(--st-text-muted)]">
            支持直接拖入 <code className="font-mono">.skytune-theme.json</code> 主题包；切换至「编辑」工作区时自动还原专业暗色模式。
          </div>
        </div>
      )}
    </div>
  );
};
