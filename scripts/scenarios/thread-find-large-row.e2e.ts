/// <reference lib="dom" />
import { expect } from "e2e";

import { test, WEB } from "./t3.ts";

test("Find highlights a row with 200,000 matches", WEB, async ({ t3, app, screen, browser }) => {
  const project = await t3.project("find-proof");
  await t3.thread({ project, title: "Large row proof", messages: ["go"] });
  await t3.open();
  const thread = screen.getByRole("button", /^Large row proof,/);
  await expect(thread).toBeVisible({ timeout: 120_000 });
  await thread.tap();
  await expect(screen.getByText("first fixture turn complete", { exact: false })).toBeVisible();
  await browser.keyboard.press("ControlOrMeta+f");
  const find = screen.getByRole("searchbox", "Find in thread");
  await expect(find).toBeVisible();
  // A DOM fixture reaches the real highlight effect without a giant replay recording.
  await browser.evaluate(`(() => {
    const scope = [...document.querySelectorAll("[data-thread-find-text]")].find((element) =>
      element.textContent.includes("first fixture turn complete"),
    );
    if (!scope) throw new Error("The replayed response is not mounted");
    scope.setAttribute("data-scenario-large-find-row", "");
    scope.textContent = "e x".repeat(200_000);
    Object.assign(scope.style, { maxHeight: "180px", overflow: "hidden" });
    return true;
  })()`);
  await find.fill("e");
  try {
    await expect
      .poll(() =>
        browser.evaluate(() => {
          const inactive = CSS.highlights.get("t3-thread-find");
          const active = CSS.highlights.get("t3-thread-find-active");
          if (active?.size !== 1 || !inactive || inactive.size + active.size >= 5_000) return false;
          const fixture = document.querySelector("[data-scenario-large-find-row]");
          for (const range of inactive) {
            if (!(range instanceof Range) || !fixture?.contains(range.startContainer)) continue;
            const rect = range.getBoundingClientRect();
            if (rect.height > 0 && rect.bottom >= 0 && rect.top <= innerHeight) return true;
          }
          return false;
        }),
      )
      .toBe(true);
  } finally {
    await app.screenshot("large-row-find");
  }
});
