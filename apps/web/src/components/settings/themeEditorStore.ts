import { createRef } from "react";
import { create } from "zustand";

import {
  getThemeDefinition,
  type ThemeAppearance,
  type ThemeHalves,
  type ThemePreference,
} from "../../themePalette";

export type ThemeEditorSessionInput = {
  editingThemeId: string | null;
  seedThemeId: string | null;
  seedName: string | null;
  initialAppearance: ThemeAppearance;
};

export type ThemeEditorSession = ThemeEditorSessionInput & {
  id: number;
  /** The control that opened the editor, which takes focus back when it closes. */
  opener: Element | null;
};

export const SELECTED_THEME_SELECTOR = '[data-theme-library-card] [aria-pressed="true"]';

type ThemeEditorStore = {
  session: ThemeEditorSession | null;
  openThemeEditor: (session: ThemeEditorSessionInput) => void;
  closeThemeEditor: () => void;
};

let nextSessionId = 0;

/** Set by the open editor: runs the step at once, or asks first when it would lose changes. */
export const themeEditorLeaveRef = createRef<(leave: () => void) => void>();

function leaveThemeEditor(leave: () => void) {
  if (themeEditorLeaveRef.current) themeEditorLeaveRef.current(leave);
  else leave();
}

export const useThemeEditorStore = create<ThemeEditorStore>((set) => ({
  session: null,
  openThemeEditor: (session) => {
    const opener = document.activeElement;
    leaveThemeEditor(() => set({ session: { ...session, id: ++nextSessionId, opener } }));
  },
  closeThemeEditor: () => set({ session: null }),
}));

export function toggleThemeEditorForTheme(input: {
  theme: ThemePreference;
  themeHalves: ThemeHalves | null;
  initialAppearance: ThemeAppearance;
}): void {
  const store = useThemeEditorStore.getState();
  if (store.session) {
    leaveThemeEditor(store.closeThemeEditor);
    return;
  }

  const baseThemeId = getThemeDefinition(input.theme)?.id ?? null;
  const activeThemeId = input.themeHalves?.[input.initialAppearance] ?? baseThemeId;
  const seedThemeId = activeThemeId ? (getThemeDefinition(activeThemeId)?.id ?? null) : null;
  store.openThemeEditor({
    editingThemeId: null,
    seedThemeId,
    seedName: null,
    initialAppearance: input.initialAppearance,
  });
}
