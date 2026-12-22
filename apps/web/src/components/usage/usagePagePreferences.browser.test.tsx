import { expect, it } from "vite-plus/test";

import { readUsagePagePreferences, saveUsagePagePreferences } from "./usagePagePreferences";

const STORAGE_KEY = "t3code:usage-page-preferences:v1";
const cleared = () => ({ [Symbol.dispose]: () => localStorage.removeItem(STORAGE_KEY) });

it("opens on turns for someone who last used the removed limits view", () => {
  using _storage = cleared();
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({ metric: "limits", windowDays: 7, hiddenProviders: ["codex"] }),
  );
  expect(readUsagePagePreferences()).toEqual({
    metric: "turns",
    windowDays: 7,
    hiddenProviders: ["codex"],
  });
});

it("keeps any agent hidden, not only those with conversation records", () => {
  using _storage = cleared();
  saveUsagePagePreferences({ metric: "tokens", windowDays: 30, hiddenProviders: ["my-agent"] });
  expect(readUsagePagePreferences().hiddenProviders).toEqual(["my-agent"]);
});
