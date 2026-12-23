import { describe, expect, it, vi } from "vite-plus/test";

import { isChunkLoadError, reloadOnceForChunkLoadError } from "./chunkReloadGuard";

function createStorageStub(): Storage {
  const store = new Map<string, string>();
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
    clear: () => store.clear(),
    key: (index) => [...store.keys()][index] ?? null,
    get length() {
      return store.size;
    },
  };
}

describe("reloadOnceForChunkLoadError", () => {
  it("reloads on the first failure and lets the second one surface", () => {
    const storage = createStorageStub();
    const reload = vi.fn();

    expect(reloadOnceForChunkLoadError(() => storage, reload, "1.0.0")).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);

    expect(reloadOnceForChunkLoadError(() => storage, reload, "1.0.0")).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

describe("isChunkLoadError", () => {
  it.each([
    ["Failed to fetch dynamically imported module: z3code://app/assets/a.js", true],
    ["Cannot read properties of undefined", false],
  ])("%s", (message, expected) => {
    expect(isChunkLoadError(new TypeError(message))).toBe(expected);
  });
});

describe("preloadChunk and trackRequiredChunkLoad", () => {
  // The guard remembers a reload for the rest of the document, so each test gets its own.
  async function stubWindowWithGuard() {
    vi.resetModules();
    const {
      handleChunkLoadErrors,
      preloadChunk,
      recoverFromChunkLoadError,
      trackRequiredChunkLoad,
    } = await import("./chunkReloadGuard");
    const storage = createStorageStub();
    const reload = vi.fn();
    const page = Object.assign(new EventTarget(), {
      sessionStorage: storage,
      location: { reload },
    });
    vi.stubGlobal("window", page);
    const fetchApp = vi.fn(async () => new Response()).mockName("fetch");
    vi.stubGlobal("fetch", fetchApp);
    handleChunkLoadErrors();
    return {
      page,
      reload,
      storage,
      fetchApp,
      preloadChunk,
      recoverFromChunkLoadError,
      trackRequiredChunkLoad,
    };
  }

  function dispatchPreloadError(page: EventTarget, payload: Error) {
    const event = Object.assign(new Event("vite:preloadError", { cancelable: true }), { payload });
    page.dispatchEvent(event);
    return event;
  }

  it("suppresses vite:preloadError reload only for a failing speculative hover preload", async () => {
    vi.useFakeTimers();
    const { page, reload, preloadChunk } = await stubWindowWithGuard();
    try {
      const deferred = Promise.withResolvers<void>();
      preloadChunk(() => deferred.promise);

      const error = new TypeError("Failed to fetch dynamically imported module: hover.js");
      dispatchPreloadError(page, error);
      deferred.reject(error);
      await vi.runAllTimersAsync();

      expect(reload).not.toHaveBeenCalled();

      // Once the speculative preload finishes, a real chunk failure still reloads once.
      dispatchPreloadError(
        page,
        new TypeError("Failed to fetch dynamically imported module: real.js"),
      );
      await vi.runAllTimersAsync();
      expect(reload).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it("still reloads for an unrelated untracked import failing while a speculative preload is pending", async () => {
    vi.useFakeTimers();
    const { page, reload, preloadChunk } = await stubWindowWithGuard();
    try {
      const speculative = Promise.withResolvers<void>();
      preloadChunk(() => speculative.promise);

      const unrelatedError = new TypeError("Failed to fetch dynamically imported module: diff.js");
      dispatchPreloadError(page, unrelatedError);
      await vi.runAllTimersAsync();

      expect(reload).toHaveBeenCalledTimes(1);
      speculative.resolve();
      await vi.runAllTimersAsync();
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it("still reloads when a required load rejects with the same error as a speculative preload", async () => {
    vi.useFakeTimers();
    const { page, reload, preloadChunk, trackRequiredChunkLoad } = await stubWindowWithGuard();
    try {
      const shared = Promise.withResolvers<void>();
      preloadChunk(() => shared.promise);
      const requiredPromise = trackRequiredChunkLoad(() => shared.promise).catch(() => {});

      const sharedError = new TypeError("Failed to fetch dynamically imported module: shared.js");
      dispatchPreloadError(page, sharedError);
      shared.reject(sharedError);
      await requiredPromise;
      await vi.runAllTimersAsync();

      expect(reload).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it("keeps the page while the app cannot be reached and reloads once it can", async () => {
    const { page, reload, storage, fetchApp, recoverFromChunkLoadError } =
      await stubWindowWithGuard();
    try {
      fetchApp.mockRejectedValueOnce(new TypeError("Failed to fetch"));
      const message = "Failed to fetch dynamically imported module: usage.js";
      dispatchPreloadError(page, new TypeError(message));
      expect(await recoverFromChunkLoadError()).toBe("unreachable");
      expect(reload).not.toHaveBeenCalled();
      // The router would reload by itself for the same failure unless it believes it did.
      expect(storage.getItem(`tanstack_router_reload:${message}`)).toBe("1");

      fetchApp.mockResolvedValueOnce(new Response(null, { status: 502 }));
      expect(await recoverFromChunkLoadError()).toBe("unreachable");
      expect(reload).not.toHaveBeenCalled();

      expect(await recoverFromChunkLoadError()).toBe("reloading");
      expect(reload).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
