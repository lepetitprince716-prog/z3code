import { describe, expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "../../index.css";
import { emulatePhone } from "../../../test/phone";
import { render } from "../../../test/render";
import { Dialog, DialogHeader, DialogPopup, DialogTitle, DialogTrigger } from "./dialog";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "./menu";

describe("Back on a phone", () => {
  it("closes the top layer, then the one below, then belongs to the page again", async () => {
    using phone = emulatePhone();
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

    phone.back();
    await expect.element(page.getByText("Rename")).not.toBeInTheDocument();
    await expect.element(page.getByText("Project")).toBeVisible();

    phone.back();
    await expect.element(page.getByText("Project")).not.toBeInTheDocument();
    expect(phone.watching()).toBe(0);
  });
});
