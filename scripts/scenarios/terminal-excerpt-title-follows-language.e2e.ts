import { expect } from "e2e";

import { runPromise, test, WEB } from "./t3.ts";
import { terminalKeys } from "./terminal-keys.ts";

test(
  "A thread started with only a terminal excerpt gets a title in the app's language",
  WEB,
  async ({ t3, app, browser, screen }) => {
    await t3.project("demo");
    await t3.open("/settings/general");
    await screen.getByLabel("Language", { exact: true }).tap();
    await screen.getByText("中文（简体）", { exact: true }).tap();
    await screen.getByLabel("语言", { exact: true }).waitFor();

    await t3.open();
    const toggle = screen.getByRole("button", "显示或隐藏终端");
    await toggle.tap();
    const input = browser.locator('[aria-label="终端输入"][data-workspace-focus-default]');
    await input.waitFor();
    await input.focus();
    await browser.keyboard.type("printf 'first\\nsecond\\n'\n");
    await browser.keyboard.press((await runPromise(terminalKeys)).selectAll);
    await browser.locator("canvas.cursor-text").secondaryTap();
    await screen.getByText("添加到对话", { exact: true }).tap();

    const excerpt = browser
      .locator('[data-testid="composer-editor"]')
      .getByText(/第 \d+(?:–\d+)? 行/);
    await excerpt.waitFor();
    const expectedTitle = (await excerpt.textContent())!.trim();
    await app.screenshot("terminal-excerpt-draft-row");
    await expect(browser.locator('[data-testid="sidebar-draft-row"]')).toContainText(expectedTitle);
    await toggle.tap();
    await screen.getByRole("button", "发送消息", { exact: true }).tap();
    await browser.locator("[data-thread-title-chevron]").waitFor({ state: "attached" });
    const title = screen.getByRole("navigation", "会话路径导航").getByRole("heading");

    await app.screenshot("terminal-excerpt-and-thread-title");
    await expect(title).toHaveText(expectedTitle);
  },
);
