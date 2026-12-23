import { getResolvedOrResolveTheme, registerCustomTheme, type DiffsTheme } from "@pierre/diffs";

/** The pierre themes with each faint syntax color moved until it reads on every code surface. */
export const READABLE_LIGHT_THEME_NAME = "t3-light";
export const READABLE_DARK_THEME_NAME = "t3-dark";

const MIN_CONTRAST = 4.5;
// The darkest light code surface is a changed word on a deleted line (#f8d3d4, luminance
// 0.71), rounded down for margin.
const DARKEST_LIGHT_SURFACE_LUMINANCE = 0.69;
// The lightest dark code surface is Grove's code background (luminance 0.031), rounded up.
const LIGHTEST_DARK_SURFACE_LUMINANCE = 0.032;

type Rgb = [number, number, number];

function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((channel) => {
    const value = channel / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Moves a #rrggbb(aa) color in steps that keep its hue until it reads. */
function stepUntil(color: string, reads: (rgb: Rgb) => boolean, step: (channel: number) => number) {
  const match = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(color);
  if (!match) return color;
  let rgb = [0, 2, 4].map((start) => Number.parseInt(match[1]!.slice(start, start + 2), 16)) as Rgb;
  if (reads(rgb)) return color;
  while (!reads(rgb)) rgb = rgb.map(step) as Rgb;
  return `#${rgb.map((channel) => channel.toString(16).padStart(2, "0")).join("")}${match[2] ?? ""}`;
}

export function readableOnLightCode(color: string, minContrast = MIN_CONTRAST): string {
  return stepUntil(
    color,
    (rgb) => (DARKEST_LIGHT_SURFACE_LUMINANCE + 0.05) / (luminance(rgb) + 0.05) >= minContrast,
    (channel) => Math.floor(channel * 0.96),
  );
}

export function readableOnDarkCode(color: string, minContrast = MIN_CONTRAST): string {
  return stepUntil(
    color,
    (rgb) => (luminance(rgb) + 0.05) / (LIGHTEST_DARK_SURFACE_LUMINANCE + 0.05) >= minContrast,
    (channel) => Math.ceil(255 - (255 - channel) * 0.96),
  );
}

type ZedTheme = NonNullable<DiffsTheme["zed"]>;

// Pairs that differ only in lightness would merge at one floor. The darker color of each pair
// goes further, keeping pierre-light's order: numbers stay darker than operators, punctuation
// darker than comments, and decorators darker than property names.
const FURTHER_COLORS = new Set(["#1ca1c7", "#636363", "#1a85d4"]);
const FURTHER_MIN_CONTRAST = 6;

/** The t3-light color for a pierre-light syntax color. */
function readableLightSyntaxColor(color: string): string {
  return readableOnLightCode(
    color,
    FURTHER_COLORS.has(color.toLowerCase()) ? FURTHER_MIN_CONTRAST : MIN_CONTRAST,
  );
}

// Punctuation and comments differ only in lightness, so comments go further to stay the brighter.
const DARK_COMMENT_COLOR = "#737373";
const DARK_COMMENT_MIN_CONTRAST = 5.2;

/** The t3-dark color for a pierre-dark syntax color. */
function readableDarkSyntaxColor(color: string): string {
  return readableOnDarkCode(
    color,
    color === DARK_COMMENT_COLOR ? DARK_COMMENT_MIN_CONTRAST : MIN_CONTRAST,
  );
}

function withReadableSyntax(
  theme: ZedTheme,
  name: string,
  adjust: (color: string) => string,
): ZedTheme {
  const syntax = Object.fromEntries(
    Object.entries(theme.style.syntax ?? {}).map(([scope, style]) => [
      scope,
      typeof style === "string"
        ? adjust(style)
        : style.color
          ? { ...style, color: adjust(style.color) }
          : style,
    ]),
  );
  return { ...theme, name, style: { ...theme.style, syntax } };
}

// Themes resolve on the main thread and reach the diff workers already resolved.
for (const [name, source, adjust] of [
  [READABLE_LIGHT_THEME_NAME, "pierre-light", readableLightSyntaxColor],
  [READABLE_DARK_THEME_NAME, "pierre-dark", readableDarkSyntaxColor],
] as const) {
  registerCustomTheme(
    name,
    async () => {
      const base = await getResolvedOrResolveTheme(source, "highlights");
      if (!base.zed) throw new Error(`${source} has no Highlights palette`);
      return withReadableSyntax(base.zed, name, adjust);
    },
    "zed",
  );
}
