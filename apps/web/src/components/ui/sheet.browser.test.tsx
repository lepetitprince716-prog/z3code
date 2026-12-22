import { expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";

import { render } from "../../../test/render";
import { CommandDialog } from "./command";
import { Sheet, SheetPopup } from "./sheet";

it("dims the page though the page is inside the command palette's dialog", async () => {
  await using _screen = await render(
    <CommandDialog open={false}>
      <Sheet open>
        <SheetPopup aria-label="List" side="bottom">
          Everything that waits
        </SheetPopup>
      </Sheet>
    </CommandDialog>,
    { router: false },
  );
  await expect.element(page.getByRole("dialog", { name: "List" })).toBeVisible();
  expect(document.querySelector('[data-slot="sheet-backdrop"]')).not.toBeNull();
});
