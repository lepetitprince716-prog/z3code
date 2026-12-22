/// <reference lib="dom" />
import { expect } from "e2e";

import { run } from "./shell.ts";
import { runPromise, test, WEB } from "./t3.ts";

test(
  "An open scheduled-task branch picker finds newly fetched refs",
  WEB,
  async ({ t3, app, browser, screen }) => {
    const project = await t3.project("demo");
    const upstream = `${project}-upstream.git`;
    const updater = `${project}-updater`;
    const git = (...args: string[]) => run("git", args, { cwd: project });
    await runPromise(git("init", "--bare", "--initial-branch=main", upstream));
    await runPromise(git("remote", "add", "origin", upstream));
    await runPromise(git("push", "-u", "origin", "main"));
    await runPromise(git("clone", upstream, updater));
    await runPromise(
      git(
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
      ),
    );

    await t3.open("/settings/scheduled-tasks");
    await screen.getByRole("button", "New task").click();
    await screen.getByRole("combobox", "Base branch").tap();
    const search = screen.getByPlaceholder("Search branches…");
    await screen.getByRole("option", /^main\b/).waitFor();
    await search.fill("review-target");
    await screen.getByText("No branches found.", { exact: true }).waitFor();

    await runPromise(git("-C", updater, "push", "origin", "HEAD:main", "HEAD:review-target"));
    await runPromise(git("fetch", "origin"));
    await runPromise(git("show-ref", "--verify", "refs/remotes/origin/review-target"));
    // The user ran the fetch in another window and comes back to this one.
    await browser.evaluate(() => window.dispatchEvent(new Event("focus")));

    try {
      await expect(screen.getByRole("option", /^origin\/\s*review-target/)).toBeVisible();
    } finally {
      await app.screenshot("scheduled-task-after-external-fetch");
    }
  },
);
