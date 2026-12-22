/// <reference lib="dom" />
// The DOM lib types the function this scenario runs in the page.
import { expect } from "e2e";

import { test, WEB } from "./t3.ts";

const FILE = "reports/100% #1? draft.md";

test(
  "A relative Codex citation whose name has % # ? opens its file",
  WEB,
  async ({ t3, app, browser, screen }) => {
    // The viewer renders in a shadow root that locators do not reach.
    const sourceText = () =>
      browser.evaluate(() => {
        for (const host of document.querySelectorAll("*")) {
          const content = host.shadowRoot?.querySelector("[data-content]");
          if (content) return content.textContent ?? "";
        }
        return null;
      });

    const project = await t3.project("demo", { [FILE]: "Title\nQuarterly draft body\n" });
    // User messages render Codex directives through the same Markdown pipeline as replies.
    const thread = await t3.thread({
      project,
      title: "Citation",
      messages: [`See :codex-file-citation{path="${FILE}" line_range_start="2"}`],
    });
    await t3.open(thread);
    // A message sent through the CLI shows collapsed under its sender.
    await screen.getByRole("button", /^Agent See/).tap();

    const citation = screen.getByRole("link", /^100% #1\? draft\.md/);
    await expect(citation).toBeVisible();
    await citation.tap();
    await expect.poll(sourceText).toContain("Quarterly draft body");
    const path = await browser.evaluate(
      () =>
        document
          .querySelector("[data-surface-subheader]")
          ?.firstElementChild?.textContent?.trim() ?? null,
    );
    expect(path).toBe(FILE);
    expect(path?.split("/").includes(".")).toBe(false);
    await app.screenshot("citation-opened");
  },
);
