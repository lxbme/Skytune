import { useStudioStore } from "@/store/studioStore";
import { resolveEffectiveTheme, ThemePack } from "@/themes";

export interface EffectiveThemeContext {
  theme: ThemePack;
  isPerformTab: boolean;
  isThemed: boolean;
  showDecorations: boolean;
  showTachie: boolean;
  tachieOpacity: number;
}

/**
 * Returns the active ThemePack for the current tab.
 * On the Edit tab ("编辑"), always returns DEFAULT_THEME_PACK with decorations & tachie disabled.
 */
export function useEffectiveTheme(): EffectiveThemeContext {
  const activeTab = useStudioStore((s) => s.activeTab);
  const performThemeId = useStudioStore((s) => s.performThemeId);
  const customThemes = useStudioStore((s) => s.customThemes);
  const themeShowDecorations = useStudioStore((s) => s.themeShowDecorations);
  const themeShowTachie = useStudioStore((s) => s.themeShowTachie);
  const themeTachieOpacity = useStudioStore((s) => s.themeTachieOpacity);

  const isPerformTab = activeTab === "perform";
  const theme = resolveEffectiveTheme(activeTab, performThemeId, customThemes);
  const isThemed = isPerformTab && !theme.isDefault;

  return {
    theme,
    isPerformTab,
    isThemed,
    showDecorations: isThemed && themeShowDecorations && theme.decorations.variant !== "none",
    showTachie: isThemed && themeShowTachie && theme.tachie !== null,
    tachieOpacity: themeTachieOpacity,
  };
}
