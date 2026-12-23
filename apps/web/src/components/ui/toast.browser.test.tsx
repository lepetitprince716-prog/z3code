import "~/index.css";

import { describe, expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { Dialog, DialogFooter, DialogHeader, DialogPopup, DialogTitle } from "./dialog";
import { Sheet, SheetPopup, SheetTitle } from "./sheet";
import { ToastProvider, toastManager } from "./toast";

const isInFront = (element: Element) => {
  const { left, top, width, height } = element.getBoundingClientRect();
  return element.contains(document.elementFromPoint(left + width / 2, top + height / 2));
};

describe("toastManager", () => {
  it("shows a toast added before any provider mounted", async () => {
    toastManager.add({ type: "info", title: "Raised before the first render" });

    await using _screen = await render(<ToastProvider>{null}</ToastProvider>);

    await expect.element(page.getByText("Raised before the first render")).toBeVisible();
  });

  it("clamps a long error description unless the toast asks for all of it", async () => {
    const clamped = "Clamped: the peer said no. ".repeat(8);
    const whole = "Whole: the peer said no. ".repeat(8);
    toastManager.add({ type: "error", title: "Clamped error", description: clamped });
    toastManager.add({
      type: "error",
      title: "Whole error",
      description: whole,
      data: { fullDescription: true },
    });

    await using _screen = await render(<ToastProvider>{null}</ToastProvider>);

    await expect.element(page.getByText(clamped.trim())).toHaveClass("line-clamp-4");
    await expect.element(page.getByText(whole.trim())).not.toHaveClass("line-clamp-4");
  });

  it.each([
    { name: "a wide window", width: 1024, height: 720, body: 480 },
    { name: "a phone", width: 390, height: 700, body: 900 },
  ])("leaves a dialog's close button and footer free in $name", async (view) => {
    const { innerWidth, innerHeight } = window;
    await using _viewport = {
      [Symbol.asyncDispose]: () => page.viewport(innerWidth, innerHeight),
    };
    await page.viewport(view.width, view.height);
    await using _screen = await render(
      <ToastProvider timeout={0}>
        <Dialog defaultOpen>
          <DialogPopup className="max-w-3xl">
            <DialogHeader>
              <DialogTitle>Edit project</DialogTitle>
            </DialogHeader>
            <div className="min-h-0 overflow-auto">
              <div style={{ height: view.body }} />
            </div>
            <DialogFooter>
              <button type="button">Save</button>
            </DialogFooter>
          </DialogPopup>
        </Dialog>
      </ToastProvider>,
    );
    const close = page.getByRole("button", { name: "Close", exact: true });
    await expect.element(close).toBeVisible();
    const id = toastManager.add({ type: "info", title: "Raised over a dialog" });
    const toast = page.getByText("Raised over a dialog");
    await expect.element(toast).toBeVisible();
    await expect.poll(() => document.getAnimations().length).toBe(0);

    for (const name of ["Close", "Save"]) {
      const button = page
        .getByRole("dialog", { name: "Edit project" })
        .getByRole("button", { name, exact: true })
        .element();
      expect(isInFront(button)).toBe(true);
    }
    toastManager.close(id);
  });

  it("leaves the actions over a file in the right panel free", async () => {
    await using _screen = await render(
      <ToastProvider timeout={0}>
        <div data-surface-subheader="" className="fixed inset-x-0 top-13 flex h-10 justify-end">
          <button type="button">Copy file</button>
        </div>
      </ToastProvider>,
    );
    const id = toastManager.add({ type: "info", title: "Raised over a panel" });
    await expect.element(page.getByText("Raised over a panel")).toBeVisible();

    await expect.poll(() => document.getAnimations().length).toBe(0);

    await expect
      .poll(() => isInFront(page.getByRole("button", { name: "Copy file" }).element()))
      .toBe(true);
    toastManager.close(id);
  });

  it("moves off the close button of a sheet that opens under it", async () => {
    const { innerWidth, innerHeight } = window;
    await using _viewport = {
      [Symbol.asyncDispose]: () => page.viewport(innerWidth, innerHeight),
    };
    await page.viewport(844, 390);
    const id = toastManager.add({ type: "info", title: "Raised before the sheet" });
    const content = (open: boolean) => (
      <ToastProvider timeout={0}>
        <Sheet open={open}>
          <SheetPopup side="bottom">
            <SheetTitle>Your turn</SheetTitle>
            <div style={{ height: 300 }} />
          </SheetPopup>
        </Sheet>
      </ToastProvider>
    );
    await using screen = await render(content(false));
    await expect.element(page.getByText("Raised before the sheet")).toBeVisible();
    await expect.poll(() => document.getAnimations().length).toBe(0);
    await screen.rerender(content(true));

    const close = page.getByRole("dialog", { name: "Your turn" }).getByRole("button", {
      name: "Close",
    });
    await expect.element(close).toBeInViewport({ ratio: 1 });
    await expect.poll(() => document.getAnimations().length).toBe(0);
    await expect.poll(() => isInFront(close.element())).toBe(true);
    toastManager.close(id);
  });
});
