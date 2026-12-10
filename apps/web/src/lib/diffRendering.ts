import {
  getResolvedOrResolveTheme,
  hasResolvedThemes,
  registerCustomTheme,
  resolveTheme,
} from "@pierre/diffs";
import type { ThemeSyntax } from "@t3tools/shared/themePalettes";
import { useSyncExternalStore } from "react";

import {
  getAppliedThemeSyntax,
  notifyThemeSyntaxListeners,
  subscribeToThemeSyntax,
} from "../themePalette";
import { READABLE_LIGHT_THEME_NAME } from "./readableSyntaxTheme";

// Light mode uses a darker pierre-light so syntax stays readable on every code surface.
export const DIFF_THEME_NAMES = {
  light: READABLE_LIGHT_THEME_NAME,
  dark: "pierre-dark",
} as const;

export type DiffThemeName = string;

const syntaxThemeNames = new WeakMap<ThemeSyntax, string>();
const registeredSyntaxThemes = new Set<string>();
const loadingSyntaxThemes = new Set<string>();

// Highlights caches a palette by name, and a re-imported theme keeps its id, so the name follows
// the colors.
function syntaxThemeName(theme: "light" | "dark", syntax: ThemeSyntax): string {
  const known = syntaxThemeNames.get(syntax);
  if (known) return known;
  const name = `t3-syntax-${theme}-${fnv1a32(JSON.stringify(syntax)).toString(36)}`;
  syntaxThemeNames.set(syntax, name);
  return name;
}

// Imported syntax colors become a Highlights palette once it resolves; until then code keeps Pierre.
export function resolveDiffThemeName(theme: "light" | "dark"): DiffThemeName {
  const syntax = getAppliedThemeSyntax(theme);
  if (!syntax) return DIFF_THEME_NAMES[theme];
  const name = syntaxThemeName(theme, syntax);
  if (hasResolvedThemes([name], "highlights")) return name;
  if (!registeredSyntaxThemes.has(name)) {
    registeredSyntaxThemes.add(name);
    registerCustomTheme(
      name,
      async () => {
        const base = await getResolvedOrResolveTheme(DIFF_THEME_NAMES[theme], "highlights");
        if (!base.zed) throw new Error(`${DIFF_THEME_NAMES[theme]} has no Highlights palette`);
        const foreground = syntax.foreground?.color;
        return {
          ...base.zed,
          name,
          style: {
            ...base.zed.style,
            ...(foreground ? { "editor.foreground": foreground } : {}),
            syntax,
          },
        };
      },
      "zed",
    );
  }
  if (!loadingSyntaxThemes.has(name)) {
    loadingSyntaxThemes.add(name);
    // A failed load is forgotten, so the next read tries again, as Pierre's own loaders do.
    resolveTheme(name, "highlights")
      .then(notifyThemeSyntaxListeners, (cause: unknown) =>
        console.error(`Could not load the ${name} code theme.`, cause),
      )
      .finally(() => loadingSyntaxThemes.delete(name));
  }
  return DIFF_THEME_NAMES[theme];
}

export function useDiffThemeName(theme: "light" | "dark"): DiffThemeName {
  return useSyncExternalStore(subscribeToThemeSyntax, () => resolveDiffThemeName(theme));
}

const FNV_OFFSET_BASIS_32 = 0x811c9dc5;
const FNV_PRIME_32 = 0x01000193;

function fnv1a32(input: string, seed = FNV_OFFSET_BASIS_32, multiplier = FNV_PRIME_32): number {
  let hash = seed >>> 0;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, multiplier) >>> 0;
  }
  return hash >>> 0;
}

export const DIFF_SURFACE_THEME_UNSAFE_CSS = `
[data-diffs-header],
[data-diff],
[data-file],
[data-error-wrapper],
[data-virtualizer-buffer] {
  --diffs-header-font-family: var(--font-sans) !important;
  --diffs-font-family: var(--font-mono) !important;
  --diffs-bg: var(--code-background) !important;
  --diffs-light-bg: var(--code-background) !important;
  --diffs-dark-bg: var(--code-background) !important;
  --diffs-token-light-bg: transparent;
  --diffs-token-dark-bg: transparent;

  /* Gutter, context, and row tints all derive from the code surface the diff
     body sits on. Mixing from the canvas leaves the gutter looking unthemed
     when a palette separates the two. */
  --diffs-bg-context-override: color-mix(in srgb, var(--code-background) 97%, var(--code-foreground));
  --diffs-bg-hover-override: color-mix(in srgb, var(--code-background) 94%, var(--code-foreground));
  --diffs-bg-separator-override: color-mix(
    in srgb,
    var(--code-background) 95%,
    var(--code-foreground)
  );
  --diffs-bg-buffer-override: color-mix(in srgb, var(--code-background) 90%, var(--code-foreground));

  --diffs-bg-addition-override: light-dark(
    color-mix(in srgb, var(--code-background) calc(50% - var(--appearance-contrast-boost, 0%) / 4), var(--diff-addition)),
    color-mix(in srgb, var(--code-background) calc(70% - var(--appearance-contrast-boost, 0%) / 4), var(--diff-addition))
  );
  --diffs-bg-addition-number-override: light-dark(
    color-mix(in srgb, var(--code-background) calc(35% - var(--appearance-contrast-boost, 0%) / 4), var(--diff-addition)),
    color-mix(in srgb, var(--code-background) calc(60% - var(--appearance-contrast-boost, 0%) / 4), var(--diff-addition))
  );
  --diffs-bg-addition-hover-override: color-mix(in srgb, var(--code-background) 85%, var(--diff-addition));
  /* Pierre resolves emphasis on the host, before the diff's overrides can inherit. */
  /* Light emphasis stays above t3-light's readable syntax luminance floor. */
  --diffs-bg-addition-emphasis: light-dark(
    rgb(from var(--diffs-addition-base) r g b / 15%),
    rgb(from var(--diffs-addition-base) r g b / calc(20% + var(--appearance-contrast-boost, 0%) / 4))
  );

  --diffs-bg-deletion-override: light-dark(
    color-mix(in srgb, var(--code-background) calc(50% - var(--appearance-contrast-boost, 0%) / 4), var(--diff-deletion)),
    color-mix(in srgb, var(--code-background) calc(70% - var(--appearance-contrast-boost, 0%) / 4), var(--diff-deletion))
  );
  --diffs-bg-deletion-number-override: light-dark(
    color-mix(in srgb, var(--code-background) calc(35% - var(--appearance-contrast-boost, 0%) / 4), var(--diff-deletion)),
    color-mix(in srgb, var(--code-background) calc(60% - var(--appearance-contrast-boost, 0%) / 4), var(--diff-deletion))
  );
  --diffs-bg-deletion-hover-override: color-mix(
    in srgb,
    var(--code-background) 85%,
    var(--diff-deletion)
  );
  --diffs-bg-deletion-emphasis: light-dark(
    rgb(from var(--diffs-deletion-base) r g b / 15%),
    rgb(from var(--diffs-deletion-base) r g b / calc(20% + var(--appearance-contrast-boost, 0%) / 4))
  );

  background-color: var(--diffs-bg) !important;
  color: var(--code-foreground) !important;
}

/* The library's change-icon colors are tuned for dark canvases; light mode takes the app's darker tokens. */
[data-change-icon="new"] {
  color: var(
    --diff-added-icon,
    light-dark(var(--diff-addition-foreground), var(--diffs-addition-base))
  ) !important;
}
[data-change-icon="deleted"] {
  color: light-dark(var(--diff-deletion-foreground), var(--diffs-deletion-base)) !important;
}
/* The page sets --diff-modified-icon to a muted T3 blue, so the common case stays quiet. */
[data-change-icon="change"],
[data-change-icon="rename-pure"],
[data-change-icon="rename-changed"] {
  color: var(
    --diff-modified-icon,
    light-dark(var(--info-foreground), var(--diffs-modified-base))
  ) !important;
}
`;
