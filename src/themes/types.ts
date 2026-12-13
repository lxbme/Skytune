/**
 * Strongly-typed, extensible Theme Pack schema for Sky-Tune Studio.
 *
 * Design rules:
 * - Ships with the neutral Default Studio Dark pack built-in.
 * - Additional Theme Packs are imported dynamically from `.skytune-theme.json` files.
 * - Theme packs ONLY affect the Perform tab ("演奏"); Edit tab ("编辑") always resolves to Default Studio Dark.
 */

export type ThemePackId = string;

export type ThemeColorScheme = "dark" | "light";

export interface ThemeCssTokens {
  "--st-bg-base": string;
  "--st-bg-surface": string;
  "--st-bg-panel": string;
  "--st-bg-elevated": string;
  "--st-bg-input": string;
  "--st-bg-hover": string;
  "--st-bg-active": string;
  "--st-border-subtle": string;
  "--st-border-divider": string;
  "--st-border-strong": string;
  "--st-text-primary": string;
  "--st-text-body": string;
  "--st-text-secondary": string;
  "--st-text-muted": string;
  "--st-accent-l1": string;
  "--st-accent-l1-soft": string;
  "--st-accent-l1-border": string;
  "--st-accent-l1-text": string;
  "--st-accent-l2": string;
  "--st-accent-l2-soft": string;
  "--st-accent-l2-border": string;
  "--st-accent-l2-text": string;
  "--st-accent-tonic": string;
  "--st-cta-bg": string;
  "--st-cta-hover": string;
  "--st-cta-text": string;
  "--st-status-ok": string;
  "--st-status-ok-soft": string;
  "--st-status-ok-text": string;
  "--st-status-warn": string;
  "--st-status-warn-soft": string;
  "--st-status-warn-text": string;
  "--st-status-danger": string;
  "--st-status-danger-soft": string;
  "--st-status-danger-text": string;
  "--st-slider-track": string;
  "--st-slider-thumb": string;
  "--st-slider-thumb-border": string;
  "--st-scrollbar-thumb": string;
  "--st-scrollbar-thumb-hover": string;
}

export interface WaterfallThemePalette {
  bgTop: string;
  bgBottom: string;
  oddLaneBg: string;
  tonicLaneBg: string;
  laneDivider: string;
  groupDivider: string;
  beatLine: string;
  barLine: string;
  barNumber: string;
  loopWash: string;
  noteL1: string;
  noteL1Tonic: string;
  noteL2: string;
  noteStrike: string;
  noteBorder: string | null;
  noteGloss: string | null;
  noteAttackLine: string;
  noteStrikeAttackLine: string;
  noteLabel: string;
  noteStrikeLabel: string;
  noteRadius: number;
  hitLine: string;
  hitBarL1: string;
  hitBarL2: string;
  footerBg: string;
  footerHitBg: string;
  footerText: string;
  footerTonicText: string;
  footerHitText: string;
  stagePattern: "none" | "polka-dots";
  hitSparkleStyle: "none" | "hearts";
}

export interface ScrubberThemePalette {
  bg: string;
  playedWash: string;
  loopWash: string;
  loopEdge: string;
  wavePlayed: string;
  waveUnplayed: string;
  noteL1Played: string;
  noteL1Unplayed: string;
  noteL2Played: string;
  noteL2Unplayed: string;
  playhead: string;
}

export interface KeyboardThemeConfig {
  containerBg: string;
  containerBorder: string;
  keyRadius: string;
  keyBg: string;
  keyBorder: string;
  keyText: string;
  keyHoverBg: string;
  keyHoverBorder: string;
  keySubText: string;
  keyGlyphText: string;
  keyShadow: string;
  tonicBg: string;
  tonicBorder: string;
  tonicText: string;
  tonicHoverBg: string;
  tonicHoverBorder: string;
  tonicTopBar: string;
  activeL1Bg: string;
  activeL1Border: string;
  activeL1Text: string;
  activeL1SubText: string;
  activeL2Bg: string;
  activeL2Border: string;
  activeL2Text: string;
  activeL2SubText: string;
}

export interface ThemeDecorationsConfig {
  variant: "none" | "pastel-ribbon";
  topBarAccent: boolean;
  stageCornerOrnaments: boolean;
  stageTag?: string | null;
  keyboardFrameOrnaments: boolean;
  sidebarHeaderBanner: boolean;
  sidebarBannerText?: string | null;
  panelFooterMascot: boolean;
  playerDockRibbon: boolean;
}

export interface ThemeButtonLogosConfig {
  brandLogo: "default" | "ribbon-ears";
  playButtonStyle: "default" | "ear-crown";
  autoPlayCtaIcon: "default" | "mini-bow";
  keyGlyphStyle: "default" | "kawaii-glyphs";
  activeTrackBadge: "default" | "mini-bow";
}

export interface ThemeMascotStatusMessages {
  idle?: string;
  playing?: string;
  countdown?: string;
  paused?: string;
  finished?: string;
}

export interface ThemeTachieConfig {
  imageUrl: string;
  chibiUrl?: string | null;
  name: string;
  tagline?: string;
  defaultOpacity: number;
  reactiveBounce: boolean;
  mascotStatus?: ThemeMascotStatusMessages;
}

export interface ThemeTitlebarConfig {
  bg: string;
  bgGradient: string | null;
  borderBottom: string;
  titleColor: string;
  subtitleColor: string;
  controlText: string;
  controlHoverBg: string;
  controlHoverText: string;
  closeHoverBg: string;
  closeHoverText: string;
  windowFrameBorder: string;
  brandStyle: "default" | "ribbon";
  accentTag: string | null;
}

export interface ThemePack {
  format?: "skytune-theme-pack";
  schemaVersion?: number;
  id: ThemePackId;
  name: string;
  subtitle: string;
  description: string;
  badge: string;
  colorScheme: ThemeColorScheme;
  isDefault: boolean;
  previewSwatches: [string, string, string, string];
  cssVars: ThemeCssTokens;
  titlebar: ThemeTitlebarConfig;
  waterfall: WaterfallThemePalette;
  scrubber: ScrubberThemePalette;
  keyboard: KeyboardThemeConfig;
  decorations: ThemeDecorationsConfig;
  buttonLogos: ThemeButtonLogosConfig;
  tachie: ThemeTachieConfig | null;
}
