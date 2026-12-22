import { useState } from "react";
import { expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";
import { emulateReducedMotion } from "../../../test/reducedMotion";
import { render } from "../../../test/render";
import { Sheet, SheetPopup, SheetTitle } from "./sheet";

function DetailsSheet() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetPopup side="bottom">
          <SheetTitle>Details</SheetTitle>
        </SheetPopup>
      </Sheet>
    </>
  );
}

it.each([
  { name: "slides in from its edge", reduce: false, moved: ["translate"] },
  { name: "appears in place with reduced motion", reduce: true, moved: [] },
])("a sheet $name", async ({ reduce, moved }) => {
  await using _media = await emulateReducedMotion(reduce);
  await using _screen = await render(<DetailsSheet />);
  const transitions: string[] = [];
  document.addEventListener("transitionrun", (event) => {
    if ((event.target as Element).matches("[data-slot=sheet-popup]"))
      transitions.push(event.propertyName);
  });

  await page.getByRole("button", { name: "Open", exact: true }).click();
  const sheet = page.getByRole("dialog");
  await expect.element(sheet).toBeVisible();
  await expect
    .poll(() => Math.round(sheet.element().getBoundingClientRect().bottom))
    .toBe(window.innerHeight);
  expect(transitions).toEqual(moved);
});
