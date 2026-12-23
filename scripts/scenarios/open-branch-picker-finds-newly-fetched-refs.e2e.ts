/// <reference lib="dom" />
import { expect } from "e2e";

import { markRefRefresh } from "./ref-refresh.ts";
import { run } from "./shell.ts";
import { runPromise, test, WEB } from "./t3.ts";

test(
  "An open branch picker can find a branch fetched outside the app",
  WEB,
  async ({ t3, app, browser, screen }) => {
    const project = await t3.project("demo", {
      "z3code.json": JSON.stringify({ defaultThreadEnvMode: "local" }),
    });
    const upstream = `${project}-upstream.git`;
    const updater = `${project}-updater`;
    const git = (...args: string[]) => runPromise(run("git", args, { cwd: project }));
    await git("init", "--bare", "--initial-branch=main", upstream);
    await git("remote", "add", "origin", upstream);
    await git("push", "-u", "origin", "main");
    await git("clone", upstream, updater);

    await markRefRefresh(browser);

    await t3.open();
    await screen.getByRole("button", "New thread in demo", { exact: true }).first().tap();
    await browser
      .locator('[data-slot="combobox-trigger"][aria-label^="Branch:"]:visible')
      .first()
      .tap();
    await screen.getByRole("option", "main current").waitFor();
    await browser.locator('html[data-ref-refresh="done"]').waitFor({ state: "attached" });
    // Searched before the fetch, so only a reload of the open list can show the new branch.
    await screen.getByPlaceholder("Search branches…").fill("review-target");

    await git(
      "-C",
      updater,
      "-c",
      "user.name=Scenario",
      "-c",
      "user.email=scenario@example.invalid",
      "commit",
      "--allow-empty",
      "-m",
      "Add review base",
    );
    await git("-C", updater, "push", "origin", "HEAD:main", "HEAD:review-target");
    await git("fetch", "origin");
    await git("show-ref", "--verify", "refs/remotes/origin/review-target");
    // The user ran the fetch in another window and comes back to this one.
    await browser.evaluate(() => window.dispatchEvent(new Event("focus")));

    try {
      await expect(screen.getByRole("option", /^origin\/\s*review-target/)).toBeVisible();
    } finally {
      await app.screenshot("search-after-external-fetch");
    }
  },
);
