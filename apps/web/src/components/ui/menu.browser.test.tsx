import "~/index.css";

import { expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "./menu";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "./select";

it.each(["menu", "select"])(
  "opens a %s as a sheet wherever the phone layout applies",
  async (kind) => {
    const { innerWidth, innerHeight } = window;
    await using _viewport = {
      [Symbol.asyncDispose]: () => page.viewport(innerWidth, innerHeight),
    };
    await page.viewport(700, 500);
    await using _screen = await render(
      kind === "menu" ? (
        <Menu defaultOpen>
          <MenuTrigger>Actions</MenuTrigger>
          <MenuPopup>
            <MenuItem>Rename</MenuItem>
          </MenuPopup>
        </Menu>
      ) : (
        <Select defaultOpen defaultValue="Rename">
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectPopup>
            <SelectItem value="Rename">Rename</SelectItem>
          </SelectPopup>
        </Select>
      ),
    );
    const row = page.getByRole(kind === "menu" ? "menuitem" : "option", { name: "Rename" });
    await expect.element(row).toBeVisible();
    const popup = document.querySelector(`[data-slot="${kind}-popup"]`)!;
    await expect
      .poll(() => {
        const { left, right, bottom } = popup.getBoundingClientRect();
        return [left, right, bottom].map(Math.round);
      })
      .toEqual([0, 700, 500]);
    expect(row.element().getBoundingClientRect().height).toBeGreaterThanOrEqual(40);
  },
);
