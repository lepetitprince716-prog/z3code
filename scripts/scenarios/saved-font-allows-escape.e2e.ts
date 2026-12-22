import { expect } from "e2e";

import { test, WEB } from "./t3.ts";

test(
  "Escape closes settings after a padded font name saves",
  WEB,
  async ({ t3, app, browser, screen }) => {
    await t3.open("/settings/appearance");

    await screen.getByRole("combobox", "Interface font family").tap();
    await screen.getByPlaceholder("Type a font name…").fill("  Geist Mono Variable  ");
    await screen.getByRole("option", "Geist Mono Variable", { exact: true }).tap();
    await screen.getByRole("button", "Reset interface font to default").waitFor();
    // While the font list is still closing, Escape belongs to it.
    await screen.getByPlaceholder("Type a font name…").waitFor({ state: "hidden" });
    await browser.keyboard.press("Escape");

    await app.screenshot("after-escape-from-saved-font");
    await expect(screen.getByRole("dialog", "Settings", { exact: true })).toBeHidden();
  },
);
