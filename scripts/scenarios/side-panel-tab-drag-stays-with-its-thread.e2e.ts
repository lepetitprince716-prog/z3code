/// <reference lib="dom" />
import { expect } from "e2e";

import { test, WEB } from "./t3.ts";

test(
  "Dragging a side-panel tab cannot reorder the tabs in another thread",
  WEB,
  async ({ t3, app, browser, screen }) => {
    const project = await t3.project("demo", { "note.md": "A project note" });
    const messages = ['See :codex-file-citation{path="note.md" line_range_start="1"}'];
    const first = await t3.thread({ project, title: "First panel thread", messages });
    const second = await t3.thread({ project, title: "Second panel thread", messages });
    await browser.setViewport({ width: 1440, height: 900 });
    await t3.open(first);
    const openTabs = async () => {
      await screen.getByRole("button", /^Agent See/).tap();
      await screen.getByRole("link", /^note\.md/).tap();
      await screen.getByRole("button", "Add panel surface").tap();
      await screen.getByRole("menuitem", /^Terminal/).tap();
      await screen.getByRole("button", "Close Terminal 1", { exact: true }).waitFor();
    };
    await openTabs();
    await browser.locator(`[data-sidebar-row$=":${second.threadId}"]`).click();
    await openTabs();

    const tabs = () =>
      browser.evaluate(() =>
        Array.from(
          document.querySelectorAll("[data-right-panel-tab-list] [data-active-tab]"),
          (tab) => {
            const { left, top, width, height } = tab.getBoundingClientRect();
            return { x: left + width / 2, y: top + height / 2, label: tab.textContent };
          },
        ),
      );
    const [files, terminal] = await tabs();
    if (files?.label !== "note.md" || terminal?.label !== "Terminal 1")
      throw new Error("The tabs did not open");

    await browser.mouse.move(files.x, files.y);
    await browser.mouse.down();
    await browser.mouse.move(files.x + 12, files.y);
    await browser.mouse.move(terminal.x + 8, terminal.y);
    await expect.poll(async () => (await tabs())[1]?.x ?? terminal.x).toBeLessThan(terminal.x - 5);
    await browser.keyboard.press("ControlOrMeta+[");
    await browser.waitForURL(new RegExp(first.threadId.split(":")[1]!));
    await screen.getByRole("button", "Close note.md", { exact: true }).waitFor();
    const beforeDrop = (await tabs()).map((tab) => tab.label).join(", ");
    if (beforeDrop !== "note.md, Terminal 1")
      throw new Error("The first thread's tabs did not load");
    await browser.mouse.up();

    await app.screenshot("first-thread-after-tab-drag");
    expect((await tabs()).map((tab) => tab.label)).toEqual(["note.md", "Terminal 1"]);

    const [firstFiles, firstTerminal] = await tabs();
    if (!firstFiles || !firstTerminal) throw new Error("The first thread's tabs did not load");
    await screen.swipe({ from: firstFiles, to: firstTerminal, duration: 700 });
    await expect.poll(async () => (await tabs())[0]?.label).toBe("Terminal 1");
  },
);
