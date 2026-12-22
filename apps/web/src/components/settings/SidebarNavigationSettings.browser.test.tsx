import { describe, expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import { SidebarNavigationSettings } from "./SidebarNavigationSettings";

const STORAGE_KEY = "t3code:hidden-navigation-entries:v1";

function withCleanHiddenEntries(): Disposable {
  localStorage.removeItem(STORAGE_KEY);
  return {
    [Symbol.dispose]() {
      localStorage.removeItem(STORAGE_KEY);
    },
  };
}

describe("SidebarNavigationSettings", () => {
  it("hides and shows a page's link", async () => {
    using _cleanup = withCleanHiddenEntries();
    await page.viewport(900, 600);
    await using screen = await render(<SidebarNavigationSettings />);

    const usage = screen.getByRole("switch", { name: "Usage in the sidebar" });
    await expect.element(usage).toBeChecked();
    await userEvent.click(usage);
    await expect.element(usage).not.toBeChecked();
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null")).toEqual(["usage"]);

    await userEvent.click(usage);
    await expect.element(usage).toBeChecked();
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null")).toEqual([]);
  });
});
