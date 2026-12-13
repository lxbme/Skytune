import { DEFAULT_THEME_PACK } from "@/themes/packs/default";
import {
  ThemeColorScheme,
  ThemeCssTokens,
  ThemePack,
  ThemeTachieConfig,
} from "@/themes/types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : fallback;
}

function asNullableString(value: unknown, fallback: string | null): string | null {
  if (value === null) return null;
  if (typeof value === "string" && value.trim().length > 0) return value.trim();
  return fallback;
}

function asBool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function asNumber(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}

function sanitizeImageUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (
    trimmed.startsWith("data:image/") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("http://") ||
    trimmed.startsWith("/")
  ) {
    return trimmed;
  }
  return null;
}

export function sanitizeThemeId(rawId: string): string {
  const cleaned = rawId
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  if (!cleaned || cleaned === "default") {
    return `custom-${Date.now().toString(36)}`;
  }
  return cleaned;
}

/**
 * Heuristic detector for drag-and-drop: distinguishes a Sky-Tune Theme Pack JSON
 * from a Sky Studio sheet JSON array.
 */
export function isThemePackJsonText(rawText: string): boolean {
  try {
    const parsed = JSON.parse(rawText);
    if (!isRecord(parsed)) return false;
    if (parsed.format === "skytune-theme-pack") return true;
    return isRecord(parsed.cssVars) && typeof parsed.name === "string";
  } catch {
    return false;
  }
}

/**
 * Parses, validates, and normalizes an imported `.skytune-theme.json` pack against
 * DEFAULT_THEME_PACK so partial community packs remain safe and consistent.
 */
export function parseThemePackJson(rawText: string, fallbackName = "Imported Theme"): ThemePack {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    throw new Error(`主题包 JSON 语法错误：${err instanceof Error ? err.message : String(err)}`);
  }

  if (!isRecord(parsed)) {
    throw new Error("主题包格式无效：根节点必须是 JSON 对象");
  }

  if (parsed.format !== undefined && parsed.format !== "skytune-theme-pack") {
    throw new Error(`不支持的主题包格式标识：${String(parsed.format)}`);
  }

  const name = asString(parsed.name, fallbackName);
  const rawId = typeof parsed.id === "string" ? parsed.id : name;
  const id = sanitizeThemeId(rawId);

  const colorScheme: ThemeColorScheme = parsed.colorScheme === "light" ? "light" : "dark";

  const cssVars: ThemeCssTokens = { ...DEFAULT_THEME_PACK.cssVars };
  if (isRecord(parsed.cssVars)) {
    for (const key of Object.keys(DEFAULT_THEME_PACK.cssVars) as Array<keyof ThemeCssTokens>) {
      const val = parsed.cssVars[key];
      if (typeof val === "string" && val.trim().length > 0) {
        cssVars[key] = val.trim();
      }
    }
  }

  const tbRaw = isRecord(parsed.titlebar) ? parsed.titlebar : {};
  const titlebar = {
    bg: asString(tbRaw.bg, cssVars["--st-bg-surface"]),
    bgGradient: asNullableString(tbRaw.bgGradient, null),
    borderBottom: asString(tbRaw.borderBottom, cssVars["--st-border-divider"]),
    titleColor: asString(tbRaw.titleColor, cssVars["--st-text-primary"]),
    subtitleColor: asString(tbRaw.subtitleColor, cssVars["--st-text-secondary"]),
    controlText: asString(tbRaw.controlText, cssVars["--st-text-secondary"]),
    controlHoverBg: asString(tbRaw.controlHoverBg, cssVars["--st-bg-hover"]),
    controlHoverText: asString(tbRaw.controlHoverText, cssVars["--st-text-primary"]),
    closeHoverBg: asString(tbRaw.closeHoverBg, cssVars["--st-status-danger"]),
    closeHoverText: asString(tbRaw.closeHoverText, "#FFFFFF"),
    windowFrameBorder: asString(tbRaw.windowFrameBorder, cssVars["--st-border-subtle"]),
    brandStyle: (tbRaw.brandStyle === "ribbon" ? "ribbon" : "default") as "default" | "ribbon",
    accentTag: asNullableString(tbRaw.accentTag, null),
  };

  const wfRaw = isRecord(parsed.waterfall) ? parsed.waterfall : {};
  const waterfall = {
    bgTop: asString(wfRaw.bgTop, cssVars["--st-bg-base"]),
    bgBottom: asString(wfRaw.bgBottom, cssVars["--st-bg-base"]),
    oddLaneBg: asString(wfRaw.oddLaneBg, DEFAULT_THEME_PACK.waterfall.oddLaneBg),
    tonicLaneBg: asString(wfRaw.tonicLaneBg, DEFAULT_THEME_PACK.waterfall.tonicLaneBg),
    laneDivider: asString(wfRaw.laneDivider, cssVars["--st-border-divider"]),
    groupDivider: asString(wfRaw.groupDivider, cssVars["--st-border-strong"]),
    beatLine: asString(wfRaw.beatLine, cssVars["--st-border-divider"]),
    barLine: asString(wfRaw.barLine, cssVars["--st-border-subtle"]),
    barNumber: asString(wfRaw.barNumber, cssVars["--st-text-muted"]),
    loopWash: asString(wfRaw.loopWash, cssVars["--st-accent-l1-soft"]),
    noteL1: asString(wfRaw.noteL1, cssVars["--st-accent-l1"]),
    noteL1Tonic: asString(wfRaw.noteL1Tonic, cssVars["--st-accent-tonic"]),
    noteL2: asString(wfRaw.noteL2, cssVars["--st-accent-l2"]),
    noteStrike: asString(wfRaw.noteStrike, cssVars["--st-cta-bg"]),
    noteBorder: asNullableString(wfRaw.noteBorder, null),
    noteGloss: asNullableString(wfRaw.noteGloss, null),
    noteAttackLine: asString(wfRaw.noteAttackLine, DEFAULT_THEME_PACK.waterfall.noteAttackLine),
    noteStrikeAttackLine: asString(
      wfRaw.noteStrikeAttackLine,
      DEFAULT_THEME_PACK.waterfall.noteStrikeAttackLine
    ),
    noteLabel: asString(wfRaw.noteLabel, cssVars["--st-cta-text"]),
    noteStrikeLabel: asString(wfRaw.noteStrikeLabel, cssVars["--st-cta-text"]),
    noteRadius: asNumber(wfRaw.noteRadius, DEFAULT_THEME_PACK.waterfall.noteRadius, 0, 14),
    hitLine: asString(wfRaw.hitLine, cssVars["--st-border-strong"]),
    hitBarL1: asString(wfRaw.hitBarL1, cssVars["--st-accent-l1"]),
    hitBarL2: asString(wfRaw.hitBarL2, cssVars["--st-accent-l2"]),
    footerBg: asString(wfRaw.footerBg, cssVars["--st-bg-panel"]),
    footerHitBg: asString(wfRaw.footerHitBg, cssVars["--st-accent-l1-soft"]),
    footerText: asString(wfRaw.footerText, cssVars["--st-text-secondary"]),
    footerTonicText: asString(wfRaw.footerTonicText, cssVars["--st-accent-tonic"]),
    footerHitText: asString(wfRaw.footerHitText, cssVars["--st-text-primary"]),
    stagePattern: (wfRaw.stagePattern === "polka-dots" ? "polka-dots" : "none") as
      | "none"
      | "polka-dots",
    hitSparkleStyle: (wfRaw.hitSparkleStyle === "hearts" ? "hearts" : "none") as
      | "none"
      | "hearts",
  };

  const scRaw = isRecord(parsed.scrubber) ? parsed.scrubber : {};
  const scrubber = {
    bg: asString(scRaw.bg, cssVars["--st-bg-input"]),
    playedWash: asString(scRaw.playedWash, cssVars["--st-accent-l1-soft"]),
    loopWash: asString(scRaw.loopWash, cssVars["--st-accent-l1-soft"]),
    loopEdge: asString(scRaw.loopEdge, cssVars["--st-accent-l1"]),
    wavePlayed: asString(scRaw.wavePlayed, cssVars["--st-status-ok"]),
    waveUnplayed: asString(scRaw.waveUnplayed, DEFAULT_THEME_PACK.scrubber.waveUnplayed),
    noteL1Played: asString(scRaw.noteL1Played, cssVars["--st-accent-l1"]),
    noteL1Unplayed: asString(scRaw.noteL1Unplayed, cssVars["--st-accent-l1-border"]),
    noteL2Played: asString(scRaw.noteL2Played, cssVars["--st-accent-l2"]),
    noteL2Unplayed: asString(scRaw.noteL2Unplayed, cssVars["--st-accent-l2-border"]),
    playhead: asString(scRaw.playhead, cssVars["--st-text-primary"]),
  };

  const kbRaw = isRecord(parsed.keyboard) ? parsed.keyboard : {};
  const keyboard = {
    containerBg: asString(kbRaw.containerBg, cssVars["--st-bg-panel"]),
    containerBorder: asString(kbRaw.containerBorder, cssVars["--st-border-subtle"]),
    keyRadius: asString(kbRaw.keyRadius, DEFAULT_THEME_PACK.keyboard.keyRadius),
    keyBg: asString(kbRaw.keyBg, cssVars["--st-bg-elevated"]),
    keyBorder: asString(kbRaw.keyBorder, cssVars["--st-border-subtle"]),
    keyText: asString(kbRaw.keyText, cssVars["--st-text-primary"]),
    keyHoverBg: asString(kbRaw.keyHoverBg, cssVars["--st-bg-hover"]),
    keyHoverBorder: asString(kbRaw.keyHoverBorder, cssVars["--st-border-strong"]),
    keySubText: asString(kbRaw.keySubText, cssVars["--st-text-muted"]),
    keyGlyphText: asString(kbRaw.keyGlyphText, cssVars["--st-text-muted"]),
    keyShadow: asString(kbRaw.keyShadow, "none"),
    tonicBg: asString(kbRaw.tonicBg, cssVars["--st-bg-elevated"]),
    tonicBorder: asString(kbRaw.tonicBorder, cssVars["--st-accent-tonic"]),
    tonicText: asString(kbRaw.tonicText, cssVars["--st-accent-tonic"]),
    tonicHoverBg: asString(kbRaw.tonicHoverBg, cssVars["--st-bg-hover"]),
    tonicHoverBorder: asString(kbRaw.tonicHoverBorder, cssVars["--st-accent-tonic"]),
    tonicTopBar: asString(kbRaw.tonicTopBar, cssVars["--st-accent-tonic"]),
    activeL1Bg: asString(kbRaw.activeL1Bg, cssVars["--st-accent-l1"]),
    activeL1Border: asString(kbRaw.activeL1Border, cssVars["--st-accent-l1-border"]),
    activeL1Text: asString(kbRaw.activeL1Text, cssVars["--st-cta-text"]),
    activeL1SubText: asString(kbRaw.activeL1SubText, cssVars["--st-cta-text"]),
    activeL2Bg: asString(kbRaw.activeL2Bg, cssVars["--st-accent-l2"]),
    activeL2Border: asString(kbRaw.activeL2Border, cssVars["--st-accent-l2-border"]),
    activeL2Text: asString(kbRaw.activeL2Text, cssVars["--st-cta-text"]),
    activeL2SubText: asString(kbRaw.activeL2SubText, cssVars["--st-cta-text"]),
  };

  const decRaw = isRecord(parsed.decorations) ? parsed.decorations : {};
  const decorations = {
    variant: (decRaw.variant === "pastel-ribbon" ? "pastel-ribbon" : "none") as
      | "none"
      | "pastel-ribbon",
    topBarAccent: asBool(decRaw.topBarAccent, false),
    stageCornerOrnaments: asBool(decRaw.stageCornerOrnaments, false),
    stageTag: asNullableString(decRaw.stageTag, null),
    keyboardFrameOrnaments: asBool(decRaw.keyboardFrameOrnaments, false),
    sidebarHeaderBanner: asBool(decRaw.sidebarHeaderBanner, false),
    sidebarBannerText: asNullableString(decRaw.sidebarBannerText, null),
    panelFooterMascot: asBool(decRaw.panelFooterMascot, false),
    playerDockRibbon: asBool(decRaw.playerDockRibbon, false),
  };

  const logoRaw = isRecord(parsed.buttonLogos) ? parsed.buttonLogos : {};
  const buttonLogos = {
    brandLogo: (logoRaw.brandLogo === "ribbon-ears" ? "ribbon-ears" : "default") as
      | "default"
      | "ribbon-ears",
    playButtonStyle: (logoRaw.playButtonStyle === "ear-crown" ? "ear-crown" : "default") as
      | "default"
      | "ear-crown",
    autoPlayCtaIcon: (logoRaw.autoPlayCtaIcon === "mini-bow" ? "mini-bow" : "default") as
      | "default"
      | "mini-bow",
    keyGlyphStyle: (logoRaw.keyGlyphStyle === "kawaii-glyphs" ? "kawaii-glyphs" : "default") as
      | "default"
      | "kawaii-glyphs",
    activeTrackBadge: (logoRaw.activeTrackBadge === "mini-bow" ? "mini-bow" : "default") as
      | "default"
      | "mini-bow",
  };

  let tachie: ThemeTachieConfig | null = null;
  if (isRecord(parsed.tachie)) {
    const imageUrl = sanitizeImageUrl(parsed.tachie.imageUrl);
    if (imageUrl) {
      const chibiUrl = sanitizeImageUrl(parsed.tachie.chibiUrl);
      const msRaw = isRecord(parsed.tachie.mascotStatus) ? parsed.tachie.mascotStatus : undefined;
      tachie = {
        imageUrl,
        chibiUrl,
        name: asString(parsed.tachie.name, name),
        tagline: typeof parsed.tachie.tagline === "string" ? parsed.tachie.tagline.trim() : undefined,
        defaultOpacity: asNumber(parsed.tachie.defaultOpacity, 0.92, 0.2, 1),
        reactiveBounce: asBool(parsed.tachie.reactiveBounce, true),
        mascotStatus: msRaw
          ? {
              idle: typeof msRaw.idle === "string" ? msRaw.idle : undefined,
              playing: typeof msRaw.playing === "string" ? msRaw.playing : undefined,
              countdown: typeof msRaw.countdown === "string" ? msRaw.countdown : undefined,
              paused: typeof msRaw.paused === "string" ? msRaw.paused : undefined,
              finished: typeof msRaw.finished === "string" ? msRaw.finished : undefined,
            }
          : undefined,
      };
    }
  }

  let previewSwatches: [string, string, string, string] = [
    cssVars["--st-bg-base"],
    cssVars["--st-accent-l1"],
    cssVars["--st-accent-tonic"],
    cssVars["--st-accent-l2"],
  ];
  if (
    Array.isArray(parsed.previewSwatches) &&
    parsed.previewSwatches.length >= 4 &&
    parsed.previewSwatches.slice(0, 4).every((c) => typeof c === "string" && c.trim().length > 0)
  ) {
    previewSwatches = [
      String(parsed.previewSwatches[0]).trim(),
      String(parsed.previewSwatches[1]).trim(),
      String(parsed.previewSwatches[2]).trim(),
      String(parsed.previewSwatches[3]).trim(),
    ];
  }

  return {
    format: "skytune-theme-pack",
    schemaVersion: 1,
    id,
    name,
    subtitle: asString(parsed.subtitle, "自定义主题包"),
    description: asString(parsed.description, "用户导入的演奏工作区主题包。"),
    badge: asString(parsed.badge, "已导入"),
    colorScheme,
    isDefault: false,
    previewSwatches,
    cssVars,
    titlebar,
    waterfall,
    scrubber,
    keyboard,
    decorations,
    buttonLogos,
    tachie,
  };
}
