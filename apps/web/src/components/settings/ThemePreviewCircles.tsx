import { useGT } from "gt-react";
import { MoonIcon, SunIcon } from "lucide-react";
import { cn } from "../../lib/utils";
import {
  getStandardThemeColors,
  getThemeColorsForMode,
  getThemeModes,
  type ThemeAppearance,
  type ThemeColors,
  type ThemeDefinition,
} from "../../themePalette";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

type ThemeCardPreview = {
  mode: ThemeAppearance;
  colors: ThemeColors;
};
export type ThemeCardDefinition = {
  id: string;
  label: string;
  previews: ReadonlyArray<ThemeCardPreview>;
};
export type ThemeMode = ThemeAppearance | "system";
export type ThemeCardPreviewColors = ThemeCardPreview["colors"];

export const STANDARD_THEME_CARDS: ReadonlyArray<ThemeCardDefinition> = [
  {
    id: "default",
    label: "z3code",
    previews: (["light", "dark"] as const).map((mode) => ({
      mode,
      colors: getStandardThemeColors(mode),
    })),
  },
];

export function previewColorsOf(
  card: ThemeCardDefinition,
  mode: ThemeAppearance,
): ThemeCardPreviewColors | null {
  return card.previews.find((preview) => preview.mode === mode)?.colors ?? null;
}

export function getThemeCardDefinition(theme: ThemeDefinition): ThemeCardDefinition {
  return {
    id: theme.id,
    label: theme.label,
    previews: getThemeModes(theme).map((mode) => ({
      mode,
      colors: getThemeColorsForMode(theme, mode) ?? theme.colors,
    })),
  };
}

/** The theme's page over its accent and its actions, as flat shares of one disc. */
export function ThemePreviewCircle({
  colors,
  className,
}: {
  colors: ThemeCardPreviewColors;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn("block size-14 shrink-0 rounded-full border border-input", className)}
      style={{
        background: `conic-gradient(${colors.canvas} 25%, ${colors.messageAction} 25% 50%, ${colors.accent} 50% 75%, ${colors.canvas} 75%) border-box`,
      }}
    />
  );
}

export function ThemePreviewCircles({
  label,
  activeModes,
  onSelectMode,
  previews,
}: {
  label: string;
  activeModes: ReadonlyArray<ThemeMode>;
  onSelectMode: (mode: ThemeMode) => void;
  previews: ThemeCardDefinition["previews"];
}) {
  const gt = useGT();
  return (
    <div className="flex min-h-16 items-center justify-center gap-2.5 px-2 pt-3">
      {previews.map((preview) => {
        const mode = preview.mode;
        const isPicked = activeModes.includes(mode);
        return (
          <SharedTooltipTrigger
            key={mode}
            render={
              <button
                aria-label={
                  mode === "light"
                    ? gt`Use ${{ label }} light mode`
                    : gt`Use ${{ label }} dark mode`
                }
                aria-pressed={isPicked}
                className={cn(
                  "focus-ring relative flex size-17 shrink-0 cursor-pointer items-center justify-center rounded-full border-2 border-transparent transition-colors focus-visible:-outline-offset-5",
                  isPicked ? "border-primary" : "hover:border-input",
                )}
                onClick={(event) => {
                  event.stopPropagation();
                  onSelectMode(mode);
                }}
                type="button"
              >
                <ThemePreviewCircle colors={preview.colors} />
                {isPicked ? (
                  <span
                    aria-hidden
                    className="pointer-events-none absolute right-0 bottom-0 flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground"
                  >
                    {mode === "light" ? (
                      <SunIcon className="size-3" />
                    ) : (
                      <MoonIcon className="size-3" />
                    )}
                  </span>
                ) : null}
              </button>
            }
            label={mode === "light" ? gt`Use for light mode only` : gt`Use for dark mode only`}
          />
        );
      })}
    </div>
  );
}
