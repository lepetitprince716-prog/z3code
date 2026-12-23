import { expect } from "e2e";

import { withFailingCodex } from "./failing-codex.ts";
import { test, WEB } from "./t3.ts";

// The title command should run, even though it fails; an empty fork would reject the request first.
test(
  "Regenerate title on a fresh fork reaches the title model with the inherited history",
  WEB,
  async ({ t3, app, screen }) => {
    await withFailingCodex("The title model refused this request.", async () => {
      const project = await t3.project("demo");
      const thread = await t3.thread({ project, title: "Earlier work", messages: ["first"] });
      await t3.open(thread);

      await expect(screen.getByText("first fixture turn complete", { exact: false })).toBeVisible();
      await screen.getByRole("button", "Fork from this response").first().tap();
      const forkActions = screen.getByRole("button", "Thread actions for Earlier work (fork)");
      await expect(forkActions).toBeVisible();

      await forkActions.tap();
      await screen.getByRole("menuitem", "More").tap();
      await screen.getByRole("menuitem", "Regenerate title").tap();
      await expect(screen.getByText("Couldn't regenerate thread title")).toBeVisible();
      await app.screenshot("regenerate-result");
      await expect(screen.getByText("Codex stopped with an error", { exact: false })).toBeVisible();
    });
  },
);
