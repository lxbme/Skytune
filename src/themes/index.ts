import type React from "react";
import type { WorkspaceTab } from "@/store/studioStore";
import { DEFAULT_THEME_PACK } from "@/themes/packs/default";
import { ThemePack, ThemePackId } from "@/themes/types";

export * from "@/themes/types";
export * from "@/themes/themeImport";
export { DEFAULT_THEME_PACK };

/** Built-in packs shipped with Sky-Tune Studio. Custom packs are imported dynamically by users. */
export const BUILTIN_THEME_PACKS: readonly ThemePack[] = [DEFAULT_THEME_PACK];

export function listAllThemePacks(customThemes: readonly ThemePack[]): ThemePack[] {
  const seen = new Set<string>(["default"]);
  const list: ThemePack[] = [DEFAULT_THEME_PACK];
  for (const pack of customThemes) {
    if (!pack || !pack.id || seen.has(pack.id)) continue;
    seen.add(pack.id);
    list.push(pack);
  }
  return list;
}

export function getThemePack(
  id: ThemePackId | string | null | undefined,
  customThemes: readonly ThemePack[] = []
): ThemePack {
  if (!id || id === "default") return DEFAULT_THEME_PACK;
  const found = customThemes.find((t) => t.id === id);
  return found ?? DEFAULT_THEME_PACK;
}

/**
 * Core isolation rule:
 * Theme packs ONLY affect the Perform ("演奏") workspace tab.
 * Whenever the user switches to Edit ("编辑"), the UI cleanly resolves to DEFAULT_THEME_PACK
 * so editing stays restrained, neutral, and professional.
 */
export function resolveEffectiveTheme(
  activeTab: WorkspaceTab,
  selectedPerformThemeId: ThemePackId,
  customThemes: readonly ThemePack[] = []
): ThemePack {
  if (activeTab !== "perform") {
    return DEFAULT_THEME_PACK;
  }
  return getThemePack(selectedPerformThemeId, customThemes);
}

export function themeVarsToStyle(theme: ThemePack): React.CSSProperties {
  return theme.cssVars as unknown as React.CSSProperties;
}
