import { describe, expect, test } from "bun:test";
import { BUILTIN_SAMPLES } from "@/core/sampleSheets";
import { useStudioStore } from "@/store/studioStore";
import {
  BUILTIN_THEME_PACKS,
  DEFAULT_THEME_PACK,
  isThemePackJsonText,
  parseThemePackJson,
  resolveEffectiveTheme,
} from "@/themes";

const SAMPLE_IMPORTED_THEME_JSON = JSON.stringify({
  format: "skytune-theme-pack",
  schemaVersion: 1,
  id: "pastel-concert",
  name: "Pastel Concert",
  subtitle: "柔和粉彩舞台",
  colorScheme: "light",
  cssVars: {
    "--st-bg-base": "#FFF6F9",
    "--st-accent-l1": "#F06292",
  },
  titlebar: {
    bg: "#FFE3EE",
    brandStyle: "ribbon",
    accentTag: "Pastel ✿",
  },
  decorations: {
    variant: "pastel-ribbon",
    topBarAccent: true,
    stageCornerOrnaments: true,
    stageTag: "Pastel Concert",
  },
  buttonLogos: {
    brandLogo: "ribbon-ears",
    playButtonStyle: "ear-crown",
    keyGlyphStyle: "kawaii-glyphs",
  },
  tachie: {
    imageUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    chibiUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    name: "Stage Companion",
    defaultOpacity: 0.85,
    reactiveBounce: true,
  },
});

describe("Productized Theme Pack import & Edit tab isolation", () => {
  test("ships only Default Studio Dark theme and Canon in D built-in sheet", () => {
    expect(BUILTIN_THEME_PACKS.map((p) => p.id)).toEqual(["default"]);
    expect(DEFAULT_THEME_PACK.cssVars["--st-bg-base"]).toBe("#111114");
    expect(DEFAULT_THEME_PACK.tachie).toBeNull();
    expect(DEFAULT_THEME_PACK.decorations.variant).toBe("none");

    expect(BUILTIN_SAMPLES.map((s) => s.id)).toEqual(["builtin_canon"]);
    expect(BUILTIN_SAMPLES[0].load().notes.length).toBeGreaterThan(500);
  });

  test("parses, validates, and sanitizes imported theme packs", () => {
    expect(isThemePackJsonText(SAMPLE_IMPORTED_THEME_JSON)).toBe(true);
    expect(isThemePackJsonText(`[{"name":"Sheet","songNotes":[]}]`)).toBe(false);

    const parsed = parseThemePackJson(SAMPLE_IMPORTED_THEME_JSON);
    expect(parsed.id).toBe("pastel-concert");
    expect(parsed.isDefault).toBe(false);
    expect(parsed.colorScheme).toBe("light");
    expect(parsed.cssVars["--st-bg-base"]).toBe("#FFF6F9");
    expect(parsed.titlebar.brandStyle).toBe("ribbon");
    expect(parsed.buttonLogos.keyGlyphStyle).toBe("kawaii-glyphs");
    expect(parsed.tachie?.imageUrl.startsWith("data:image/png;base64,")).toBe(true);

    // Rejects unsafe image URLs cleanly
    const unsafe = parseThemePackJson(
      JSON.stringify({
        format: "skytune-theme-pack",
        id: "unsafe-test",
        name: "Unsafe Test",
        tachie: { imageUrl: "javascript:alert(1)", name: "Bad" },
      })
    );
    expect(unsafe.tachie).toBeNull();
  });

  test("applies imported theme ONLY on Perform tab and enforces Default Studio Dark on Edit tab", () => {
    const customPack = parseThemePackJson(SAMPLE_IMPORTED_THEME_JSON);

    expect(resolveEffectiveTheme("perform", "default", [customPack]).id).toBe("default");
    expect(resolveEffectiveTheme("perform", "pastel-concert", [customPack]).id).toBe(
      "pastel-concert"
    );
    expect(resolveEffectiveTheme("perform", "pastel-concert", [customPack]).titlebar.brandStyle).toBe(
      "ribbon"
    );

    // Edit tab MUST remain restrained & professional
    const editResolved = resolveEffectiveTheme("edit", "pastel-concert", [customPack]);
    expect(editResolved.id).toBe("default");
    expect(editResolved.tachie).toBeNull();
    expect(editResolved.decorations.variant).toBe("none");
    expect(editResolved.titlebar.brandStyle).toBe("default");
  });

  test("imports, switches, and removes custom themes in store + auto-dismisses toast", async () => {
    const store = useStudioStore.getState();

    const imported = await store.importThemePackFromJson(SAMPLE_IMPORTED_THEME_JSON);
    expect(imported.id).toBe("pastel-concert");
    expect(useStudioStore.getState().performThemeId).toBe("pastel-concert");
    expect(useStudioStore.getState().customThemes.some((t) => t.id === "pastel-concert")).toBe(
      true
    );

    // Removing the active custom theme safely falls back to default
    await store.removeCustomTheme("pastel-concert");
    expect(useStudioStore.getState().performThemeId).toBe("default");
    expect(useStudioStore.getState().customThemes.some((t) => t.id === "pastel-concert")).toBe(
      false
    );

    // Toast auto-dismiss check
    store.setToast("已导入主题包", 30);
    expect(useStudioStore.getState().statusToast).toBe("已导入主题包");
    await new Promise((r) => setTimeout(r, 60));
    expect(useStudioStore.getState().statusToast).toBeNull();
  });
});
