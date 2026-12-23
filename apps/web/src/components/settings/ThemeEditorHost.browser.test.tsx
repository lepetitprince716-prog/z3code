import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { act, render } from "../../../test/render";
import { getThemeSnapshot } from "../../hooks/useTheme";
import { getCustomThemes, invalidateCustomThemes } from "../../themePalette";
import { ThemeEditorHost } from "./ThemeEditorHost";
import { type ThemeEditorSessionInput, useThemeEditorStore } from "./themeEditorStore";

vi.mock("../../hooks/useEnvironmentTheme", () => ({ useEnvironmentThemeDefinitions: () => [] }));

function setup() {
  localStorage.clear();
  invalidateCustomThemes();
  useThemeEditorStore.setState(useThemeEditorStore.getInitialState(), true);
}

const open = (session: Partial<ThemeEditorSessionInput> = {}) =>
  act(() =>
    useThemeEditorStore.getState().openThemeEditor({
      editingThemeId: null,
      seedThemeId: null,
      seedName: null,
      initialAppearance: "dark",
      ...session,
    }),
  );
const editor = () => page.getByRole("dialog", { name: "Create theme" });
const nameField = () => page.getByRole("textbox", { name: "Theme name" });

it("uses a created theme only for the appearance it was made for", async () => {
  setup();
  await using _screen = await render(<ThemeEditorHost />);
  await open();
  await nameField().fill("Night");
  await editor().getByRole("button", { name: "Create theme" }).click();
  await expect.element(editor()).not.toBeInTheDocument();

  const { theme, themeHalves } = getThemeSnapshot();
  expect(themeHalves).toEqual({ dark: getCustomThemes()[0]!.id });
  expect(theme).not.toBe(getCustomThemes()[0]!.id);
});

it("asks before Escape, closing or another theme takes unsaved changes away", async () => {
  setup();
  await using _screen = await render(<ThemeEditorHost />);
  await open();
  await nameField().fill("Night");

  for (const leave of [
    () => userEvent.keyboard("{Escape}"),
    () => page.getByRole("button", { name: "Close the theme editor" }).click(),
    () => page.getByRole("button", { name: "Cancel", exact: true }).click(),
    () => open({ seedName: "Other" }),
  ]) {
    await leave();
    await expect.element(page.getByText("Discard your changes?")).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Keep editing" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect.element(nameField()).toHaveFocus();
    await expect.element(nameField()).toHaveValue("Night");
  }

  await open({ seedName: "Other" });
  await page.getByRole("button", { name: "Discard", exact: true }).click();
  await expect.element(nameField()).toHaveValue("Other");

  await userEvent.keyboard("{Escape}");
  await expect.element(editor()).not.toBeInTheDocument();
});
