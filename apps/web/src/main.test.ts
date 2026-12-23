import { expect, it, vi } from "vite-plus/test";

import { rememberConversationRoute } from "./lib/routeScripts";

const stackTraceLimits = vi.hoisted(() => ({ evaluating: -1, loading: -1, rendering: -1 }));
const downloads = vi.hoisted(() => ({ list: [] as string[], duringStart: [] as string[] }));

vi.mock("./appInit", () => {
  stackTraceLimits.evaluating = Error.stackTraceLimit;
  return {
    startAppServices: () => ({
      // The first route asks the workstation who is there before it loads its own modules.
      load: async () => {
        await vi.waitFor(() => expect(Error.stackTraceLimit).not.toBe(0));
        stackTraceLimits.loading = Error.stackTraceLimit;
        downloads.duringStart = [...downloads.list];
      },
    }),
  };
});
vi.mock("./AppRoot", () => ({ AppRoot: () => null }));
vi.mock("./i18n/runtime", () => ({ whenLocaleReady: async () => {} }));
vi.mock("react-dom/client", () => ({
  default: {
    createRoot: () => ({
      // React renders in a later task.
      render: () => void setTimeout(() => (stackTraceLimits.rendering = Error.stackTraceLimit)),
    }),
  },
}));

// Boots the entry in a fresh page that shares the tab's sessionStorage, as a reload does.
async function bootThenFailLazyChunk(sessionStorage: Map<string, string>) {
  vi.resetModules();
  const reload = vi.fn().mockName("location.reload");
  const page = Object.assign(new EventTarget(), {
    sessionStorage: {
      getItem: (key: string) => sessionStorage.get(key) ?? null,
      setItem: (key: string, value: string) => sessionStorage.set(key, value),
      removeItem: (key: string) => sessionStorage.delete(key),
    },
    location: { reload },
  });
  vi.stubGlobal("window", page);
  const content = ["chat.js"];
  downloads.list = [];
  vi.stubGlobal("document", {
    getElementById: (id: string) => (id === "route-scripts" ? { content } : null),
    head: { append: (scripts: string[]) => downloads.list.push(...scripts.splice(0)) },
  });
  vi.stubGlobal("fetch", async () => new Response());
  try {
    const { boot } = await import("./bootstrap");
    await boot;
    page.dispatchEvent(new Event("vite:preloadError", { cancelable: true }));
    await (await import("./lib/chunkReloadGuard")).recoverFromChunkLoadError();
    return reload;
  } finally {
    vi.unstubAllGlobals();
  }
}

it("reloads only once when a lazy chunk fails after every boot", async () => {
  const sessionStorage = new Map<string, string>();

  expect(await bootThenFailLazyChunk(sessionStorage)).toHaveBeenCalledTimes(1);
  expect(await bootThenFailLazyChunk(sessionStorage)).not.toHaveBeenCalled();
});

it("captures no stacks while modules are evaluated, but does while the first route loads", async () => {
  const limit = Error.stackTraceLimit;
  await bootThenFailLazyChunk(new Map());
  await vi.waitFor(() => expect(stackTraceLimits.rendering).toBe(limit));
  expect(stackTraceLimits.loading).toBe(limit);
  expect(stackTraceLimits.evaluating).toBe(0);
});

it("downloads the conversation's scripts after the first page unless the browser has shown it", async () => {
  await bootThenFailLazyChunk(new Map());
  expect(downloads).toEqual({ duringStart: [], list: ["chat.js"] });

  const localStorage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => localStorage.get(key) ?? null,
    setItem: (key: string, value: string) => localStorage.set(key, value),
  });
  rememberConversationRoute();
  await bootThenFailLazyChunk(new Map());
  expect(downloads).toEqual({ duringStart: ["chat.js"], list: ["chat.js"] });
});
