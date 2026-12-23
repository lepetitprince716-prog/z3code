// @effect-diagnostics nodeBuiltinImport:off - one case reads the stylesheet from disk.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import { describe, expect, it, vi } from "vite-plus/test";

import {
  EMBER_THEME,
  getStandardThemeColors,
  getThemeColorsForMode,
  getThemeModes,
  getCustomThemes,
  GROVE_THEME,
  invalidateCustomThemes,
  installCustomTheme,
  IRIS_THEME,
  OCEAN_THEME,
  parseThemeFile,
  removeCustomTheme,
  resolveThemeAppearance,
  serializeThemeFile,
  T3_CHAT_THEME,
  updateCustomTheme,
  CUSTOM_THEMES_STORAGE_KEY,
  createVividThemeColors,
  themeColorToHex,
  themeDerivedVariables,
  toCanonicalThemeColor,
  THEME_FILE_VERSION,
  themeIdFromName,
} from "./themePalette";
import { parseVsCodeThemeFile } from "./vscodeThemeImport";

function asHex(value: string): string {
  const hex = themeColorToHex(value);
  if (!hex) throw new Error(`Expected a theme color, received ${value}`);
  return hex.slice(0, 7);
}

function canonical(value: string): string {
  const color = toCanonicalThemeColor(value);
  if (!color) throw new Error(`Expected a theme color, received ${value}`);
  return color;
}

function contrastRatio(first: string, second: string): number {
  const toRgb = (value: string) => {
    const hex = asHex(value).slice(1);
    return [0, 1, 2].map(
      (channel) => Number.parseInt(hex.slice(channel * 2, channel * 2 + 2), 16) / 255,
    );
  };
  const luminance = (value: string) =>
    toRgb(value)
      .map((channel) => (channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4))
      .reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index]!, 0);
  const lighter = Math.max(luminance(first), luminance(second));
  const darker = Math.min(luminance(first), luminance(second));
  return (lighter + 0.05) / (darker + 0.05);
}

function channelsOf(value: string): [number, number, number] {
  return [1, 3, 5].map((index) => Number.parseInt(asHex(value).slice(index, index + 2), 16)) as [
    number,
    number,
    number,
  ];
}

const channelSpread = (value: string) =>
  Math.max(...channelsOf(value)) - Math.min(...channelsOf(value));

/** The HSL hue, where pure red is 0. */
function hueOf(value: string): number {
  const [red, green, blue] = channelsOf(value);
  const highest = Math.max(red, green, blue);
  const sector =
    highest === red
      ? (green - blue) / channelSpread(value)
      : highest === green
        ? (blue - red) / channelSpread(value) + 2
        : (red - green) / channelSpread(value) + 4;
  return (sector * 60 + 360) % 360;
}

function hueDistance(first: string, second: string): number {
  const distance = Math.abs(hueOf(first) - hueOf(second));
  return Math.min(distance, 360 - distance);
}

describe("theme files", () => {
  it("gives canonically equivalent names the same id", () => {
    expect(themeIdFromName("Cafe\u0301 Noir")).toBe(themeIdFromName("Caf\u00e9 Noir"));
    expect(themeIdFromName("\u30c6\u3099\u30de")).toBe(themeIdFromName("\u30c7\u30de"));
  });

  it("derives readable, distinctive vivid palettes from exact seeds", () => {
    const seeds: ReadonlyArray<["light" | "dark", string, string]> = [
      ["light", "#f4f9f2", "#1d8a4e"],
      ["dark", "#101a2c", "#4f8fe8"],
      ["dark", "#211a23", "#df5398"],
      ["light", "#fdf6ec", "#c2571b"],
      ["light", "#111827", "#8ab4f8"],
      ["dark", "#f5ecf5", "#a84370"],
    ];
    const channels = (value: string) =>
      [1, 3, 5].map((index) => Number.parseInt(asHex(value).slice(index, index + 2), 16)) as [
        number,
        number,
        number,
      ];
    for (const [appearance, canvas, accent] of seeds) {
      const colors = createVividThemeColors(appearance, canvas, accent);
      expect(colors.canvas).toMatch(/^oklch\(/);
      expect(colors.accent).toMatch(/^oklch\(/);
      expect(asHex(colors.canvas)).toBe(canvas);
      expect(asHex(colors.accent)).toBe(accent);
      expect(contrastRatio(colors.text, colors.canvas)).toBeGreaterThanOrEqual(7);
      expect(contrastRatio(colors.textMuted, colors.canvas)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(colors.textMuted, colors.canvas)).toBeLessThan(5.5);
      expect(contrastRatio(colors.mutedForeground, colors.muted)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(colors.mutedForeground, colors.muted)).toBeLessThan(
        contrastRatio(colors.text, colors.muted),
      );
      expect(contrastRatio(colors.placeholder, colors.surfaceRaised)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(colors.placeholder, colors.surfaceRaised)).toBeLessThan(
        contrastRatio(colors.text, colors.surfaceRaised),
      );
      expect(colors.secondaryLabel).toBe(colors.textMuted);
      expect(contrastRatio(colors.accentForeground, colors.accent)).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(colors.searchMatchForeground, colors.searchMatchBackground),
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(colors.searchMatchActiveForeground, colors.searchMatchActiveBackground),
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(colors.messageActionForeground, colors.messageAction),
      ).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(colors.messageForeground, colors.messageSurface)).toBeGreaterThanOrEqual(
        4.5,
      );
      expect(contrastRatio(colors.secondaryForeground, colors.secondary)).toBeGreaterThanOrEqual(
        4.5,
      );
      expect(contrastRatio(colors.sidebarForeground, colors.sidebar)).toBeGreaterThanOrEqual(4.5);
      expect(colors.messageAction).not.toBe(colors.accent);
      expect(asHex(colors.update)).toBe(accent);
      const [errorRed, errorGreen, errorBlue] = channels(colors.error);
      expect(errorRed).toBeGreaterThan(errorGreen * 2);
      expect(errorRed).toBeGreaterThan(errorBlue * 2);
      expect(contrastRatio(colors.error, "#ffffff")).toBeGreaterThanOrEqual(2.5);
      expect(contrastRatio(colors.errorForeground, colors.errorSurface)).toBeGreaterThanOrEqual(
        4.5,
      );
      const [warnRed, warnGreen, warnBlue] = channels(colors.warning);
      expect(warnRed).toBeGreaterThan(warnBlue);
      expect(warnGreen).toBeGreaterThan(warnBlue);
    }
  });

  it("keeps a neutral accent's actions neutral", () => {
    for (const [appearance, canvas, accent] of [
      ["light", "#ffffff", "#17181a"],
      ["dark", "#111214", "#ecedee"],
    ] as const) {
      const colors = createVividThemeColors(appearance, canvas, accent);
      expect(asHex(colors.messageAction)).toBe(accent);
      for (const role of ["messageActionHover", "accentSurface", "sidebar"] as const) {
        const [red, green, blue] = [1, 3, 5].map((start) =>
          Number.parseInt(asHex(colors[role]).slice(start, start + 2), 16),
        ) as [number, number, number];
        expect(Math.max(red, green, blue) - Math.min(red, green, blue)).toBeLessThanOrEqual(8);
      }
    }
  });

  const sampleThemes = () => {
    const vscode = (type: "dark" | "light", editor: string, sideBar: string) =>
      parseVsCodeThemeFile({
        name: `Mixed ${type}`,
        type,
        colors: {
          "editor.background": editor,
          "sideBar.background": sideBar,
          "list.hoverBackground": "#80808026",
          "list.activeSelectionBackground": "#80808040",
        },
      });
    return [
      ...[T3_CHAT_THEME, GROVE_THEME, OCEAN_THEME, EMBER_THEME, IRIS_THEME].flatMap((theme) =>
        (["light", "dark"] as const).map((mode) => getThemeColorsForMode(theme, mode)!),
      ),
      getStandardThemeColors("light"),
      getStandardThemeColors("dark"),
      // A light editor beside a dark sidebar needs its own colours in each.
      vscode("light", "#fdf6e3", "#1e1e1e").colors,
      vscode("dark", "#2e3440", "#3b4252").colors,
      createVividThemeColors("light", "#ffd7a8", "#e0561b"),
    ];
  };

  it("keeps quiet text and status colours readable on every surface a theme names", () => {
    const quietTheme = parseThemeFile({
      version: THEME_FILE_VERSION,
      name: "Quiet",
      appearance: "dark",
      canvas: "#1a1b26",
      accent: "#7aa2f7",
      colors: { mutedForeground: "#3b4261", secondaryLabel: "#3b4261", error: "#4a1220" },
    });
    for (const colors of [...sampleThemes(), quietTheme.colors]) {
      const derived = themeDerivedVariables(colors);
      for (const [prefix, text, surfaces] of [
        [
          "--app-theme-",
          colors.text,
          [
            colors.canvas,
            colors.surface,
            colors.surfaceRaised,
            colors.surfaceOverlay,
            colors.muted,
            colors.secondary,
            colors.accentSurface,
            colors.toolbarControl,
          ],
        ],
        [
          "--app-theme-sidebar-",
          colors.sidebarForeground,
          [
            colors.sidebar,
            colors.sidebarRowHover,
            colors.sidebarRowActive,
            colors.sidebarRowSelected,
            colors.sidebarControlSurface,
          ],
        ],
      ] as const) {
        const strength = (color: string) => contrastRatio(color, surfaces[0]);
        const third = derived[`${prefix}secondary-label`]!;
        const second = derived[`${prefix}muted-foreground`]!;
        expect(strength(second)).toBeGreaterThan(strength(third) * 1.1);
        expect(strength(text)).toBeGreaterThan(strength(second) * 1.1);
        for (const surface of surfaces.filter((value) => contrastRatio(text, value) > 7.1)) {
          for (const role of [
            "secondary-label",
            "icon-muted",
            "placeholder",
            "muted-foreground",
            "error-foreground",
            "warning-foreground",
          ]) {
            expect(contrastRatio(derived[`${prefix}${role}`]!, surface)).toBeGreaterThanOrEqual(
              4.5,
            );
          }
          for (const role of ["error", "warning", "focus"]) {
            expect(contrastRatio(derived[`${prefix}${role}`]!, surface)).toBeGreaterThanOrEqual(3);
          }
        }
      }
    }
  });

  it("leaves a color that already reads as the theme wrote it", () => {
    const light = getStandardThemeColors("light");
    const derived = themeDerivedVariables(light);
    expect(derived["--app-theme-muted-foreground"]).toBe(light.mutedForeground);
    expect(derived["--app-theme-secondary-label"]).toBe(light.secondaryLabel);
    expect(derived["--app-theme-sidebar-muted-foreground"]).toBe(light.sidebarMutedForeground);
    expect(derived["--app-theme-error"]).toBe(light.error);
    expect(derived["--app-theme-error-foreground"]).toBe(light.errorForeground);
  });

  it("keeps the tone of a group one quiet step from the page in every light theme", () => {
    for (const theme of [T3_CHAT_THEME, GROVE_THEME, OCEAN_THEME, EMBER_THEME, IRIS_THEME]) {
      const light = getThemeColorsForMode(theme, "light")!;
      expect(contrastRatio(light.muted, light.canvas)).toBeLessThan(1.15);
    }
  });

  it("shows attention, success and info readably on every theme's surfaces", () => {
    for (const colors of sampleThemes()) {
      const signals = themeDerivedVariables(colors);
      for (const [prefix, surfaces] of [
        ["--app-theme-", [colors.canvas, colors.surface, colors.surfaceOverlay]],
        ["--app-theme-sidebar-", [colors.sidebar]],
      ] as const) {
        for (const signal of ["attention", "success", "info"]) {
          for (const surface of surfaces) {
            expect(contrastRatio(signals[`${prefix}${signal}`]!, surface)).toBeGreaterThanOrEqual(
              3,
            );
            expect(
              contrastRatio(signals[`${prefix}${signal}-foreground`]!, surface),
            ).toBeGreaterThanOrEqual(4.5);
          }
        }
        expect(
          contrastRatio(signals[`${prefix}attention-on`]!, signals[`${prefix}attention`]!),
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("gives the editor and the signals the default colours the stylesheet paints", () => {
    const indexCss = NodeFS.readFileSync(NodePath.join(import.meta.dirname, "index.css"), "utf8");
    const root = indexCss.slice(indexCss.indexOf(":root {\n  color-scheme: light;"));
    const [light, dark] = root.split("  @variant dark {") as [string, string];
    const tokens = {
      canvas: "background",
      text: "foreground",
      surface: "card",
      surfaceOverlay: "popover",
      messageAction: "primary",
      messageActionForeground: "primary-foreground",
      mutedForeground: "muted-foreground",
      placeholder: "placeholder",
      messageSurface: "message-surface",
      error: "error",
      errorForeground: "error-foreground",
      warning: "warning",
      warningForeground: "warning-foreground",
      sidebar: "sidebar",
      codeBackground: "code-background",
    } as const;
    for (const [mode, block] of [
      ["light", light],
      ["dark", dark],
    ] as const) {
      const painted = (token: string) =>
        block.match(new RegExp(`--${token}: (#[0-9a-f]{6});`))?.[1];
      const colors = getStandardThemeColors(mode);
      for (const [role, token] of Object.entries(tokens)) {
        expect([role, asHex(colors[role as keyof typeof tokens])]).toEqual([role, painted(token)]);
      }
      const signals = themeDerivedVariables(colors);
      for (const signal of ["attention", "success", "info"]) {
        for (const name of [signal, `${signal}-foreground`]) {
          expect([name, signals[`--app-theme-${name}`]]).toEqual([name, painted(name)]);
        }
      }
    }
  });

  const BUILT_IN = [T3_CHAT_THEME, GROVE_THEME, OCEAN_THEME, EMBER_THEME, IRIS_THEME].flatMap(
    (theme) =>
      (["light", "dark"] as const).map(
        (mode) => [`${theme.id} ${mode}`, getThemeColorsForMode(theme, mode)!] as const,
      ),
  );

  it.each(BUILT_IN)("keeps failures red and apart from the action colour in %s", (_, colors) => {
    const failure = hueOf(colors.error);
    expect(Math.min(failure, 360 - failure)).toBeLessThan(15);
    expect(hueDistance(colors.error, colors.messageAction)).toBeGreaterThan(20);
  });

  it.each(BUILT_IN)("keeps quiet text quieter than titles in %s", (_, colors) => {
    for (const quiet of [colors.textMuted, colors.mutedForeground, colors.secondaryLabel]) {
      expect(contrastRatio(quiet, colors.canvas)).toBeLessThan(
        contrastRatio(colors.text, colors.canvas) * 0.8,
      );
    }
  });

  it.each(BUILT_IN)("gives popups and code their own ground in %s", (_, colors) => {
    expect(contrastRatio(colors.codeBackground, colors.canvas)).toBeGreaterThan(1.02);
    expect(channelSpread(colors.surfaceOverlay)).toBeGreaterThan(0);
    const [popup, page] = [colors.surfaceOverlay, colors.canvas].map((color) =>
      contrastRatio(color, "#000000"),
    ) as [number, number];
    expect(popup).toBeGreaterThan(page);
  });

  it("keeps a light theme's large fills close to its page", () => {
    for (const [canvas, accent] of [
      ["#fbfaf6", "#0f766e"],
      ["#ffffff", "#c2187a"],
      ["#fff4e8", "#e0561b"],
      ["#f4f9f2", "#1d8a4e"],
    ] as const) {
      const colors = createVividThemeColors("light", canvas, accent);
      for (const role of ["surface", "muted", "secondary", "codeBackground"] as const) {
        expect(contrastRatio(colors[role], canvas)).toBeLessThan(1.2);
        expect(channelSpread(colors[role])).toBeLessThan(channelSpread(canvas) + 20);
      }
    }
  });

  it("never derives an action colour that looks like deleting something", () => {
    for (const accent of ["#c2187a", "#7c3aed", "#e11d48", "#a3004c", "#e0561b", "#0f766e"]) {
      const action = hueOf(createVividThemeColors("light", "#ffffff", accent).messageAction);
      expect(Math.min(action, 360 - action)).toBeGreaterThan(12);
    }
  });

  it("builds the rest of a theme on the canvas, accent and sidebar it names", () => {
    const named = { canvas: "#fbfaf6", accent: "#0f766e", sidebar: "#17232b" };
    const { colors } = parseThemeFile({
      version: THEME_FILE_VERSION,
      name: "Few",
      appearance: "light",
      colors: named,
    });
    expect(colors.muted).toBe(createVividThemeColors("light", named.canvas, named.accent).muted);
    expect(contrastRatio(colors.sidebarForeground, named.sidebar)).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(colors.sidebarMutedForeground, named.sidebar)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(colors.sidebarForeground, colors.sidebarRowActive)).toBeGreaterThanOrEqual(
      4.5,
    );
  });

  it("keeps optional light and dark palettes under one theme id", () => {
    const theme = parseThemeFile({
      version: THEME_FILE_VERSION,
      id: "rosewood",
      name: "Rosewood",
      appearance: "light",
      colors: { canvas: "#f8fbff", text: "#10243d" },
      variants: {
        dark: { canvas: "#101827", text: "#eef5ff" },
      },
      css: "[data-chat-header] { border-bottom: 1px solid red; }",
    });

    expect(JSON.parse(serializeThemeFile(theme)).css).toBe(theme.css);
    expect(getThemeModes(theme)).toEqual(["light", "dark"]);
    expect(getThemeColorsForMode(theme, "dark")).toMatchObject({
      canvas: canonical("#101827"),
      text: canonical("#eef5ff"),
    });
    expect(getThemeModes(T3_CHAT_THEME)).toEqual(["light", "dark"]);
    expect(resolveThemeAppearance(T3_CHAT_THEME.id, true, true)).toBe("dark");
    expect(resolveThemeAppearance(T3_CHAT_THEME.id, false, false, "dark")).toBe("dark");
    expect(JSON.parse(serializeThemeFile(theme)).variants.dark).toMatchObject({
      canvas: canonical("#101827"),
      text: canonical("#eef5ff"),
    });
  });

  it("canonicalizes explicit writes without migrating untouched themes", () => {
    const stored = new Map<string, string>();
    const untouchedTheme = {
      id: "legacy",
      label: "Legacy",
      appearance: "dark",
      colors: { accent: "#5b6cff", futureRole: "hsl(10 20% 30%)" },
      collection: { id: "open-vsx:example.theme", label: "Example Theme" },
      futureMetadata: { version: 2 },
    };
    stored.set(CUSTOM_THEMES_STORAGE_KEY, JSON.stringify([untouchedTheme]));
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => stored.get(key) ?? null,
        setItem: (key: string, value: string) => stored.set(key, value),
      },
    });

    invalidateCustomThemes();
    const createdTheme = installCustomTheme(
      parseThemeFile({
        version: THEME_FILE_VERSION,
        id: "rosewood",
        name: "Rosewood",
        appearance: "light",
        colors: { canvas: "#f8fbff", accent: "#5b6cff" },
        sidebarArtwork: true,
      }),
    );
    const updatedTheme = updateCustomTheme({
      ...createdTheme,
      label: "Rosewood Night",
      colors: { ...createdTheme.colors, accent: "hsl(263 70% 58%)" },
    });

    expect(updatedTheme).toMatchObject({
      id: "rosewood",
      label: "Rosewood Night",
      colors: { accent: canonical("hsl(263 70% 58%)") },
    });
    expect(updatedTheme).not.toHaveProperty("sidebarArtwork");
    const storedThemes = JSON.parse(stored.get(CUSTOM_THEMES_STORAGE_KEY) ?? "[]");
    expect(storedThemes[0]).toEqual(untouchedTheme);
    expect(storedThemes[1]).toMatchObject({
      id: "rosewood",
      label: "Rosewood Night",
      colors: { accent: canonical("hsl(263 70% 58%)") },
    });
    expect(storedThemes[1]).not.toHaveProperty("sidebarArtwork");
    invalidateCustomThemes();
    expect(getCustomThemes().find((theme) => theme.id === "legacy")?.collection).toEqual(
      untouchedTheme.collection,
    );
    expect(getCustomThemes().find((theme) => theme.id === "rosewood")).toMatchObject({
      id: "rosewood",
      colors: { accent: canonical("hsl(263 70% 58%)") },
    });
    removeCustomTheme("rosewood");
    expect(JSON.parse(stored.get(CUSTOM_THEMES_STORAGE_KEY) ?? "[]")).toEqual([untouchedTheme]);

    vi.unstubAllGlobals();
    invalidateCustomThemes();
  });

  it("refuses to overwrite a theme library that could not be read", () => {
    const setItem = vi.fn();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: () => {
          throw new Error("storage unavailable");
        },
        setItem,
      },
    });

    invalidateCustomThemes();
    expect(getCustomThemes()).toEqual([]);
    expect(() =>
      installCustomTheme(
        parseThemeFile({
          version: THEME_FILE_VERSION,
          id: "rosewood",
          name: "Rosewood",
          appearance: "light",
          colors: { accent: "#5b6cff" },
        }),
      ),
    ).toThrow(`Couldn't read the theme library from ${CUSTOM_THEMES_STORAGE_KEY}.`);
    expect(setItem).not.toHaveBeenCalled();

    vi.unstubAllGlobals();
    invalidateCustomThemes();
  });
});
