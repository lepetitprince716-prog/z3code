import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "./index.css";
import { emulatePhone } from "../test/phone";
import { fakeTimers } from "../test/render";
import {
  dismissContextMenu,
  isContextMenuOpen,
  showContextMenuFallback,
} from "./contextMenuFallback";

const items = [
  { id: "heading", label: "Thread actions", header: true },
  { id: "disabled", label: "Unavailable", disabled: true },
  { id: "rename", label: "Rename" },
  { id: "pin", label: "Pinned", checked: true, separatorBefore: true },
  {
    id: "copy",
    label: "Copy",
    children: [
      { id: "copy-unavailable", label: "Unavailable copy", disabled: true },
      { id: "path", label: "Path" },
      { id: "branch", label: "Branch" },
    ],
  },
];

function setup() {
  const origin = document.createElement("button");
  origin.textContent = "Selected thread";
  document.body.append(origin);
  origin.focus();
  return {
    origin,
    [Symbol.dispose]() {
      dismissContextMenu();
      origin.remove();
    },
  };
}

function press(key: string, shiftKey = false) {
  const event = new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true });
  document.activeElement!.dispatchEvent(event);
  return event;
}

const label = () => document.activeElement?.textContent;

it("opens and cancels one submenu level at a time, then returns to the thread", async () => {
  using fixture = setup();
  const result = showContextMenuFallback(items);
  press("End");
  const parent = document.activeElement;
  press("ArrowRight");
  expect(label()).toBe("Path");
  press("ArrowLeft");
  expect(document.activeElement).toBe(parent);
  press("Enter");
  expect(label()).toBe("Path");
  press("Escape");
  expect(document.activeElement).toBe(parent);
  expect(isContextMenuOpen()).toBe(true);
  press("Escape");
  expect(document.activeElement).toBe(fixture.origin);
  await expect(result).resolves.toBeNull();
});

it("activates the focused action with Space or Enter", async () => {
  using _fixture = setup();
  const first = showContextMenuFallback(items);
  press(" ");
  await expect(first).resolves.toBe("rename");
  const second = showContextMenuFallback(items);
  press("Enter");
  await expect(second).resolves.toBe("rename");
});

it("starts on its first action from the keyboard and on none from the pointer", () => {
  using fixture = setup();
  expect(fixture.origin.matches(":focus-visible")).toBe(true);
  void showContextMenuFallback(items, undefined, "keyboard");
  expect(label()).toBe("Rename");
  dismissContextMenu();
  void showContextMenuFallback(items, undefined, "mouse");
  expect(document.activeElement?.getAttribute("role")).toBe("menu");
});

it("ignores a click from the gesture that opened the menu", async () => {
  using _fixture = setup();
  using _timers = fakeTimers();
  const result = showContextMenuFallback(items);
  const rename = page.getByRole("menuitem", { name: "Rename" }).element() as HTMLElement;
  rename.click();
  expect(isContextMenuOpen()).toBe(true);
  vi.advanceTimersToNextFrame();
  rename.click();
  await expect(result).resolves.toBe("rename");
});

it("shows a submenu in the menu's place on a phone, and Back leaves one at a time", async () => {
  const { innerWidth: width, innerHeight: height } = window;
  await using _viewport = { [Symbol.asyncDispose]: () => page.viewport(width, height) };
  await page.viewport(390, 844);
  using phone = emulatePhone();
  using _fixture = setup();
  const result = showContextMenuFallback(items, { x: 80, y: 80 }, "mouse");
  const menu = page.getByRole("menu", { name: "Context menu" });
  const submenu = page.getByRole("menu", { name: "Copy" });
  await expect
    .poll(() => {
      const { left, right, bottom } = menu.element().getBoundingClientRect();
      return [left, right, Math.round(bottom)];
    })
    .toEqual([0, 390, 844]);

  await page.getByRole("menuitem", { name: "Copy" }).click();
  await expect.element(submenu).toBeVisible();
  await expect.element(menu).not.toBeInTheDocument();
  phone.back();
  await expect.element(menu).toBeVisible();
  await expect.element(submenu).not.toBeInTheDocument();

  await page.getByRole("menuitem", { name: "Copy" }).click();
  await page.getByRole("menuitem", { name: "Back" }).click();
  await expect.element(menu).toBeVisible();
  phone.back();
  await expect(result).resolves.toBeNull();
  await expect.element(menu).not.toBeInTheDocument();
  expect(phone.watching()).toBe(0);
});

it("names what it acts on over every level on a phone, and not beside the row with a mouse", async () => {
  const { innerWidth: width, innerHeight: height } = window;
  await using _viewport = { [Symbol.asyncDispose]: () => page.viewport(width, height) };
  using _fixture = setup();
  const title = "Stop sessions from dropping after an hour, whatever the number of open tabs is";
  const heading = page.getByRole("menu", { name: title }).getByText(title, { exact: true });
  await page.viewport(1280, 844);
  void showContextMenuFallback(items, { x: 80, y: 80 }, "mouse", title);
  await expect.element(page.getByRole("menuitem", { name: "Copy" })).toBeVisible();
  await expect.element(heading).not.toBeInTheDocument();
  dismissContextMenu();

  await page.viewport(390, 844);
  void showContextMenuFallback(items, { x: 80, y: 80 }, "mouse", title);
  await expect.element(heading).toBeVisible();
  // One line, however long the title.
  expect(heading.element().getBoundingClientRect().height).toBeLessThan(40);
  await page.getByRole("menuitem", { name: "Copy" }).click();
  const submenu = page.getByRole("menu", { name: "Copy" });
  await expect.element(submenu.getByRole("menuitem", { name: "Branch" })).toBeVisible();
  await expect.element(submenu.getByText(title, { exact: true })).toBeVisible();
});

it("takes the tap beside it on a phone", async () => {
  const { innerWidth: width, innerHeight: height } = window;
  await using _viewport = { [Symbol.asyncDispose]: () => page.viewport(width, height) };
  await page.viewport(390, 844);
  using fixture = setup();
  let opened = false;
  fixture.origin.addEventListener("click", () => {
    opened = true;
  });
  const result = showContextMenuFallback(items, { x: 80, y: 80 }, "mouse");
  await page.elementLocator(document.body).click({ position: { x: 20, y: 12 } });
  await expect(result).resolves.toBeNull();
  expect(opened).toBe(false);
});
