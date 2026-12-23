import { DEFAULT_UNIFIED_SETTINGS, type UnifiedSettings } from "@t3tools/contracts/settings";
import { useSyncExternalStore } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import { TYPOGRAPHY_ADVANCED_STORAGE_KEY } from "../../appearanceFonts";
import { removeLocalStorageItem } from "../../hooks/useLocalStorage";
import { TypographySection } from "./TypographySettings";

vi.hoisted(() => vi.stubGlobal("queryLocalFonts", async () => [{ family: "Workbench Sans" }]));
const state = vi.hoisted(() => ({
  searchTargetId: null as string | null,
  settings: null as UnifiedSettings | null,
  listeners: new Set<() => void>(),
}));

vi.mock(import("./useScopedSettings"), async (original) => ({
  ...(await original()),
  useScopedSettings: (() =>
    useSyncExternalStore(
      (listener) => {
        state.listeners.add(listener);
        return () => state.listeners.delete(listener);
      },
      () => state.settings ?? DEFAULT_UNIFIED_SETTINGS,
    )) as never,
  useUpdateScopedSettings: (() => (patch: Partial<UnifiedSettings>) => {
    state.settings = { ...(state.settings ?? DEFAULT_UNIFIED_SETTINGS), ...patch };
    for (const listener of state.listeners) listener();
  }) as never,
}));
// The previews mount Ghostty and Shiki, which this test does not exercise.
vi.mock(import("./SettingsFontPreviews"), () => ({
  CodeFontPreview: () => <div />,
  PromptFontPreview: () => <div />,
  TerminalFontPreview: () => <div />,
}));
vi.mock(import("./settingsLayout"), async (original) => ({
  ...(await original()),
  useSettingsSearchTargetId: () => state.searchTargetId,
}));

function setup(searchTargetId: string | null) {
  state.searchTargetId = searchTargetId;
  state.settings = DEFAULT_UNIFIED_SETTINGS;
  state.listeners.clear();
  removeLocalStorageItem(TYPOGRAPHY_ADVANCED_STORAGE_KEY);
  return {
    [Symbol.dispose]: () => {
      state.settings = DEFAULT_UNIFIED_SETTINGS;
      state.listeners.clear();
      removeLocalStorageItem(TYPOGRAPHY_ADVANCED_STORAGE_KEY);
    },
  };
}

const interfaceFont = { role: "combobox", name: "Interface font family" } as const;

describe("TypographySection", () => {
  it("switches between the bundled font and the system's", async () => {
    using _storage = setup(null);
    await using screen = await render(<TypographySection />);
    const picker = screen.getByRole(interfaceFont.role, { name: interfaceFont.name });
    const resetButton = screen.getByRole("button", { name: "Reset interface font to default" });
    await expect.element(picker).toHaveTextContent("Geist");
    await expect.element(resetButton).not.toBeInTheDocument();

    await picker.click();
    await screen.getByRole("option", { name: "System font" }).click();
    expect(state.settings?.fontFamilySans).toBe("system-ui");
    await expect.element(picker).toHaveTextContent("System font");

    await resetButton.click();
    expect(state.settings?.fontFamilySans).toBe("");
    await expect.element(picker).toHaveTextContent("Geist");
  });

  it("takes a typed name only when the device has that font", async () => {
    using _storage = setup(null);
    await using screen = await render(<TypographySection />);
    await screen.getByRole(interfaceFont.role, { name: interfaceFont.name }).click();
    const search = screen.getByPlaceholder("Type a font name…");

    await search.fill("NoSuchFont");
    await expect.element(screen.getByText("This device has no font with that name.")).toBeVisible();
    await userEvent.keyboard("{Enter}");
    expect(state.settings).toBe(DEFAULT_UNIFIED_SETTINGS);

    await search.fill("  monospace  ");
    await expect.element(screen.getByRole("option", { name: "System monospace" })).toBeVisible();
    await userEvent.keyboard("{Enter}");
    expect(state.settings?.fontFamilySans).toBe("monospace");
  });

  it("lists the installed fonts once asked for them", async () => {
    using _storage = setup(null);
    await using screen = await render(<TypographySection />);
    await screen.getByRole(interfaceFont.role, { name: interfaceFont.name }).click();
    const installed = screen.getByRole("option", { name: "Workbench Sans" });
    await expect.element(installed).not.toBeInTheDocument();

    await screen.getByRole("button", { name: "Show installed fonts" }).click();
    await installed.click();
    expect(state.settings?.fontFamilySans).toBe("Workbench Sans");
  });
});
