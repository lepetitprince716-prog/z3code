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
