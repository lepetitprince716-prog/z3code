import { expect } from "e2e";

import { withFailingCodex } from "./failing-codex.ts";
import { test, WEB } from "./t3.ts";

const PREFIX = "Codex CLI command failed: ";
const KEPT = "The title model refused this request. ".repeat(10).slice(0, 298 - PREFIX.length);
// The emoji's two UTF-16 units straddle unit 299, where the server cuts the failure message.
const CODEX_ERROR = `${KEPT}😀 and the rest of the error`;

test(
  "A long title regeneration failure ends without a broken character",
  WEB,
  async ({ t3, app, browser, screen }) => {
    await withFailingCodex(CODEX_ERROR, async () => {
      const project = await t3.project("demo");
      const thread = await t3.thread({ project, title: "Earlier work", messages: ["first"] });
      await t3.open(thread);

      await screen.getByRole("button", "Thread actions for Earlier work").tap();
      await screen.getByRole("menuitem", "More").tap();
      await screen.getByRole("menuitem", "Regenerate title").tap();
      await expect(screen.getByText("Couldn't regenerate thread title")).toBeVisible();
      // Read the toast once: it closes by itself, and its four-line clamp hides the cut.
      const message = await browser.locator('[data-slot="toast-description"]').textContent();
      await app.screenshot("regenerate-failed");
      expect(message).toBe(`Codex stopped with an error: ${KEPT}…`);
    });
  },
);
