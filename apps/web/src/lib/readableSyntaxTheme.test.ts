import { describe, expect, it } from "vite-plus/test";

import { getResolvedOrResolveTheme } from "@pierre/diffs";
import { READABLE_DARK_THEME_NAME, readableOnLightCode } from "./readableSyntaxTheme";

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((start) => {
    const value = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(foreground: string, background: string): number {
  return (luminance(background) + 0.05) / (luminance(foreground) + 0.05);
}

// pierre-light's faintest syntax colors: yellow, cyan, orange, teal, green, pink.
const PIERRE_LIGHT_FAINT = ["#d5a910", "#08c0ef", "#d5901c", "#1ca1c7", "#199f43", "#d32a61"];
// Light code surfaces: the code background, added and deleted lines, and changed words on each.
const LIGHT_CODE_SURFACES = ["#f7f7f8", "#ecf9f4", "#fef0f0", "#ccecdf", "#f8d3d4"];

// The raised surface of the default theme, and the lightest and most tinted dark code backgrounds.
const DARK_CODE_SURFACES = ["#18191c", "#1d1e22", "#28342e", "#362b27", "#252e38", "#2a2736"];

it("keeps dark syntax readable on the code surface of every bundled theme", async () => {
  const { zed } = await getResolvedOrResolveTheme(READABLE_DARK_THEME_NAME, "highlights");
  const syntax = zed!.style.syntax!;
  expect(syntax.punctuation).toBeDefined();
  expect(syntax.comment).toBeDefined();
  for (const style of Object.values(syntax)) {
    const color = typeof style === "string" ? style : style.color;
    if (!color) continue;
    for (const surface of DARK_CODE_SURFACES) {
      expect(contrast(surface, color)).toBeGreaterThanOrEqual(4.5);
    }
  }
});

describe("readableOnLightCode", () => {
  it("brings pierre-light's faint colors to 4.5:1 on every light code surface", () => {
    for (const color of PIERRE_LIGHT_FAINT) {
      for (const surface of LIGHT_CODE_SURFACES) {
        expect(contrast(readableOnLightCode(color), surface)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
