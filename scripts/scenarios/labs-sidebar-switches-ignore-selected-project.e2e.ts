import { expect } from "e2e";

import { test, WEB } from "./t3.ts";

test(
  "Labs' sidebar switches still change this device while a project is selected",
  WEB,
  async ({ t3, app, screen }) => {
    await t3.project("demo");
    await t3.open("/settings/labs");

    const group = screen.getByRole("switch", "Group the sidebar by project");
    const twoLines = screen.getByRole("switch", "Two-line folder rows");
    await group.check();
    await expect(twoLines).toBeVisible();

    await screen.getByRole("button", "Threads", { exact: true }).tap();
    await screen.getByRole("button", "Project scope: All projects").tap();
    await screen.getByRole("menuitemradio").filter({ hasText: "demo" }).tap();
    await expect(screen.getByRole("button", "Project scope: demo")).toBeVisible();
    await screen.getByRole("button", "Labs", { exact: true }).tap();

    // A project cannot override a device preference, so the page neither names it nor locks.
    await expect(group).toBeVisible();
    await expect(screen.getByRole("button", "Project scope: demo")).toHaveCount(0);
    await app.screenshot("project-selected");
    await group.uncheck();
    await expect(twoLines).toHaveCount(0);
  },
);
