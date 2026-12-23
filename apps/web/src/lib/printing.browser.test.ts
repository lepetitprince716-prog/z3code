import "~/index.css";

import { expect, it } from "vite-plus/test";

import { preparePageForPrinting } from "./printing";

preparePageForPrinting();

const root = document.documentElement;

it("prints in the light palette and gives the chosen one back", () => {
  using _palette = {
    [Symbol.dispose]: () => {
      root.classList.remove("dark");
      delete root.dataset.themeId;
    },
  };
  root.classList.add("dark");
  root.dataset.themeId = "nightfall";

  window.dispatchEvent(new Event("beforeprint"));
  expect(root.classList.contains("dark")).toBe(false);
  expect(root.dataset.themeId).toBeUndefined();

  window.dispatchEvent(new Event("afterprint"));
  expect(root.classList.contains("dark")).toBe(true);
  expect(root.dataset.themeId).toBe("nightfall");
});

it("puts the timeline's rows in the order they have on screen", () => {
  const list = document.body.appendChild(document.createElement("div"));
  using _list = { [Symbol.dispose]: () => list.remove() };
  const rows = [480, -10_000_000, 0, 120.4].map((top) => {
    const row = document.createElement("div");
    row.style.top = `${top}px`;
    row.append(
      Object.assign(document.createElement("div"), { className: "messages-timeline-row-frame" }),
    );
    list.append(row);
    return row;
  });

  window.dispatchEvent(new Event("beforeprint"));
  expect(
    rows
      .toSorted((left, right) => Number(left.style.order) - Number(right.style.order))
      .map((row) => row.style.top),
  ).toEqual(["-1e+07px", "0px", "120.4px", "480px"]);
  window.dispatchEvent(new Event("afterprint"));
});
