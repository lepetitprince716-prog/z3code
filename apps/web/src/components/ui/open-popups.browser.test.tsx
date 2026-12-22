import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "../../index.css";
import { render } from "../../../test/render";
import { Dialog, DialogHeader, DialogPopup, DialogTitle, DialogTrigger } from "./dialog";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "./menu";

/** A desktop browser has no Back button for popups, so `back` asks the newest watcher, as Back does. */
function phone() {
  const active = new Set<CloseWatcher>();
  vi.stubGlobal(
    "CloseWatcher",
    class extends CloseWatcher {
      constructor() {
        super();
        active.add(this);
      }
      override destroy() {
        active.delete(this);
        super.destroy();
      }
    },
  );
  const matchMedia = window.matchMedia.bind(window);
  const coarse = vi
    .spyOn(window, "matchMedia")
    .mockImplementation((query) => matchMedia(query === "(pointer: coarse)" ? "all" : query));
  return {
    back: () => {
      const top = Array.from(active).at(-1);
      if (!top) throw new Error("nothing watches for Back");
      active.delete(top);
      top.requestClose();
    },
    watching: () => active.size,
    [Symbol.dispose]: () => {
      coarse.mockRestore();
      vi.unstubAllGlobals();
    },
  };
}

describe("Back on a phone", () => {
  it("closes the top layer, then the one below, then belongs to the page again", async () => {
    using device = phone();
    await using _screen = await render(
      <Dialog>
        <DialogTrigger>Open dialog</DialogTrigger>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>Project</DialogTitle>
          </DialogHeader>
          <Menu>
            <MenuTrigger>Open menu</MenuTrigger>
            <MenuPopup>
              <MenuItem>Rename</MenuItem>
            </MenuPopup>
          </Menu>
        </DialogPopup>
      </Dialog>,
    );
    await page.getByText("Open dialog").click();
    await page.getByText("Open menu").click();
    await expect.element(page.getByText("Rename")).toBeVisible();

    device.back();
    await expect.element(page.getByText("Rename")).not.toBeInTheDocument();
    await expect.element(page.getByText("Project")).toBeVisible();

    device.back();
    await expect.element(page.getByText("Project")).not.toBeInTheDocument();
    expect(device.watching()).toBe(0);
  });
});
