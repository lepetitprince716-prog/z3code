import { describe, expect, it, onTestFinished, vi } from "vite-plus/test";

const mocks = vi.hoisted(() => ({
  showBootError: vi.fn().mockName("showBootError"),
  stackTraceLimitInMain: undefined as number | undefined,
}));

vi.mock(import("./lib/bootError"), async (original) => ({
  ...(await original()),
  showBootError: mocks.showBootError,
}));

// Mirrors Vite's build preload helper when main's CSS or JS chunk fails to load.
vi.mock("./main", () => {
  mocks.stackTraceLimitInMain = Error.stackTraceLimit;
  const error = new TypeError("Failed to fetch dynamically imported module: /assets/main.js");
  const event = Object.assign(new Event("vite:preloadError", { cancelable: true }), {
    payload: error,
  });
  window.dispatchEvent(event);
  throw error;
});

function createStorageStub(initial: Record<string, string> = {}): Storage {
  const store = new Map(Object.entries(initial));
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

async function bootWithFailingMainChunk(storage: Storage, appResponse = new Response()) {
  vi.resetModules();
  mocks.showBootError.mockClear();
  const reload = vi.fn().mockName("location.reload");
  vi.stubGlobal(
    "window",
    Object.assign(new EventTarget(), { sessionStorage: storage, location: { reload } }),
  );
  vi.stubGlobal("sessionStorage", storage);
  vi.stubGlobal("document", { getElementById: () => null });
  vi.stubGlobal("fetch", async () => appResponse);
  try {
    const { boot } = await import("./bootstrap");
    await boot;
    return { reload, showBootError: mocks.showBootError };
  } finally {
    vi.unstubAllGlobals();
  }
}

describe("bootstrap", () => {
  it("reloads once instead of showing the boot error when the main chunk fails to load", async () => {
    const { reload, showBootError } = await bootWithFailingMainChunk(createStorageStub());

    expect(reload).toHaveBeenCalledTimes(1);
    expect(showBootError).not.toHaveBeenCalled();
  });

  it("shows the boot error when the main chunk fails again after the reload", async () => {
    const { reload, showBootError } = await bootWithFailingMainChunk(
      createStorageStub({ "t3code:chunk-load-reloaded": import.meta.env.APP_VERSION }),
    );

    expect(reload).not.toHaveBeenCalled();
    expect(showBootError).toHaveBeenCalledTimes(1);
  });

  it("captures stacks while the app loads only after a failed start", async () => {
    vi.setSystemTime("2026-01-01T00:01:00.000Z");
    onTestFinished(() => void vi.useRealTimers());
    const limit = Error.stackTraceLimit;
    await bootWithFailingMainChunk(createStorageStub());
    expect(mocks.stackTraceLimitInMain).toBe(0);
    expect(Error.stackTraceLimit, "after a failed start").toBe(limit);

    await bootWithFailingMainChunk(
      createStorageStub({
        "t3code:boot-failed-at": String(Date.parse("2026-01-01T00:00:00.000Z")),
      }),
    );
    expect(mocks.stackTraceLimitInMain).toBe(limit);
    expect(Error.stackTraceLimit).toBe(limit);
  });

  it("shows the boot error instead of reloading while the app cannot be reached", async () => {
    const { reload, showBootError } = await bootWithFailingMainChunk(
      createStorageStub(),
      new Response(null, { status: 502 }),
    );

    expect(reload).not.toHaveBeenCalled();
    expect(showBootError).toHaveBeenCalledTimes(1);
  });
});
