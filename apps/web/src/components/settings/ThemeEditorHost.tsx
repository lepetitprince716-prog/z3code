import { msg } from "gt-react";
import { lazy, Suspense, useRef, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";

import { useTheme } from "../../hooks/useTheme";
import { requestWorkspaceContentFocus } from "../../lib/workspaceFocus";
import { m } from "../../i18n/messages";
import {
  getThemeDefinition,
  subscribeToCustomThemes,
  type ThemeAppearance,
  type ThemeDefinition,
} from "../../themePalette";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { SELECTED_THEME_SELECTOR, useThemeEditorStore } from "./themeEditorStore";

const ThemeEditorPanel = lazy(() =>
  import("./ThemeEditorPanel").then((module) => ({ default: module.ThemeEditorPanel })),
);

function useThemeDefinition(id: string | null | undefined) {
  return useSyncExternalStore(
    subscribeToCustomThemes,
    () => (id ? (getThemeDefinition(id) ?? null) : null),
    () => null,
  );
}

export function ThemeEditorHost() {
  const session = useThemeEditorStore((store) => store.session);
  const closeThemeEditor = useThemeEditorStore((store) => store.closeThemeEditor);
  const { theme, setThemeHalf, themeHalves, refreshTheme, resolvedTheme } = useTheme();
  const editingTheme = useThemeDefinition(session?.editingThemeId);
  const seedTheme = useThemeDefinition(session?.seedThemeId);
  const createdThemeRef = useRef<string | null>(null);

  const handleSaved = (
    savedTheme: ThemeDefinition,
    { created, mergedAppearance }: { created: boolean; mergedAppearance?: ThemeAppearance },
  ) => {
    if (!created && !mergedAppearance) {
      // Reapply the palette without setTheme, which would clear a mix containing the edited theme.
      const wasActive =
        getThemeDefinition(theme)?.id === savedTheme.id ||
        themeHalves?.light === savedTheme.id ||
        themeHalves?.dark === savedTheme.id;
      if (wasActive) refreshTheme();
      return true;
    }

    // The new palette covers one appearance; the theme picked for the other one stays.
    const appearance = mergedAppearance ?? savedTheme.appearance;
    if (!setThemeHalf(appearance, savedTheme.id)) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: m(msg("Couldn't save your theme")),
          description: m(msg("Browser storage is unavailable, so the change was not kept.")),
        }),
      );
      return false;
    }
    if (created) createdThemeRef.current = savedTheme.id;
    if (appearance !== resolvedTheme) {
      toastManager.add(
        stackedThreadToast({
          type: "success",
          title: m(msg`${{ label: savedTheme.label }} added`),
          description:
            appearance === "light"
              ? m(msg("It's now your light theme."))
              : m(msg("It's now your dark theme.")),
        }),
      );
    }
    return true;
  };

  if (!session) return null;

  const close = () => {
    const created = createdThemeRef.current;
    createdThemeRef.current = null;
    flushSync(closeThemeEditor);
    const target =
      (created &&
        (document.querySelector<HTMLElement>(
          `[data-theme-library-card="${CSS.escape(created)}"] [aria-pressed="true"]`,
        ) ??
          document.querySelector<HTMLElement>(SELECTED_THEME_SELECTOR))) ||
      session.opener;
    if (target instanceof HTMLElement && target.isConnected) target.focus();
    else requestWorkspaceContentFocus();
  };

  return (
    <Suspense fallback={null}>
      <ThemeEditorPanel
        editingTheme={editingTheme}
        initialAppearance={session.initialAppearance}
        key={session.id}
        onOpenChange={(open) => {
          if (!open) close();
        }}
        onSaved={handleSaved}
        open
        restoreTheme={refreshTheme}
        seedName={session.seedName ?? undefined}
        seedTheme={seedTheme}
      />
    </Suspense>
  );
}
