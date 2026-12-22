import "~/index.css";

import { describe, expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { Dialog, DialogFooter, DialogHeader, DialogPopup, DialogTitle } from "./dialog";
import { ToastProvider, toastManager } from "./toast";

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

    const frontmost = (element: Element) => {
      const { left, top, width, height } = element.getBoundingClientRect();
      return document.elementFromPoint(left + width / 2, top + height / 2);
    };
    for (const name of ["Close", "Save"]) {
      const button = page
        .getByRole("dialog", { name: "Edit project" })
        .getByRole("button", { name, exact: true })
        .element();
      expect(button.contains(frontmost(button))).toBe(true);
    }
    toastManager.close(id);
  });
});
