// Deploys and desktop server swaps can invalidate lazy chunks; one reload fetches the fresh index.
// Keyed by build and kept across boots: a chunk loaded after boot can fail on every visit.
const CHUNK_RELOAD_GUARD_KEY = "t3code:chunk-load-reloaded";

export function reloadOnceForChunkLoadError(
  getStorage: () => Storage = () => window.sessionStorage,
  reload: () => void = () => window.location.reload(),
  build = import.meta.env.APP_VERSION,
): boolean {
  let alreadyReloaded: boolean;
  try {
    const storage = getStorage();
    alreadyReloaded = storage.getItem(CHUNK_RELOAD_GUARD_KEY) === build;
    if (!alreadyReloaded) storage.setItem(CHUNK_RELOAD_GUARD_KEY, build);
  } catch {
    // Without storage, the reload guard cannot prevent an infinite loop.
    return false;
  }
  if (alreadyReloaded) return false;
  reload();
  return true;
}

// Browsers cache a failed dynamic import per document, so only a reload can retry it.
const CHUNK_LOAD_ERROR_PREFIXES = [
  "Failed to fetch dynamically imported module", // Chromium
  "error loading dynamically imported module", // Firefox
  "Importing a module script failed", // Safari
  "Unable to preload CSS", // Vite
];

export function isChunkLoadError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : undefined;
  return (
    message !== undefined && CHUNK_LOAD_ERROR_PREFIXES.some((prefix) => message.startsWith(prefix))
  );
}

/** Whether any chunk failed in this document. */
export const chunkLoadState = { failed: false };

async function isAppReachable(): Promise<boolean> {
  try {
    const response = await fetch("/", { cache: "no-store", signal: AbortSignal.timeout(10_000) });
    return response.ok;
  } catch {
    return false;
  }
}

type ChunkRecovery = "reloading" | "unreachable" | "reloaded-before";

let recovery: Promise<ChunkRecovery> | null = null;

/**
 * Reloads for a chunk that is gone, once per build. A reload that cannot reach the app would
 * replace it with the browser's error page, so then the page stays as it is.
 */
export function recoverFromChunkLoadError(): Promise<ChunkRecovery> {
  recovery ??= isAppReachable().then((reachable) => {
    // While the document unloads, later failures belong to the same reload.
    if (reachable && reloadOnceForChunkLoadError()) return "reloading";
    recovery = null;
    return reachable ? "reloaded-before" : "unreachable";
  });
  return recovery;
}

/** Reloads on request as soon as the app can be reached; false when it cannot. */
export async function reloadWhenReachable(): Promise<boolean> {
  const reachable = await isAppReachable();
  if (reachable) window.location.reload();
  return reachable;
}

let pendingSpeculativePreloads = 0;
const speculativePreloadErrors = new WeakSet<object>();
const requiredChunkLoadErrors = new WeakSet<object>();

/**
 * Warms a lazy chunk on hover/focus without triggering a full-page reload if
 * the speculative fetch fails (for example offline or across a deploy).
 */
export function preloadChunk(load: () => Promise<unknown>): void {
  pendingSpeculativePreloads += 1;
  let promise: Promise<unknown>;
  try {
    promise = load();
  } catch (error) {
    if (typeof error === "object" && error !== null) speculativePreloadErrors.add(error);
    pendingSpeculativePreloads -= 1;
    return;
  }
  void promise
    .catch((error: unknown) => {
      if (typeof error === "object" && error !== null) speculativePreloadErrors.add(error);
    })
    .finally(() => {
      pendingSpeculativePreloads -= 1;
    });
}

/**
 * Marks errors from a user-initiated lazy chunk load as required so a concurrent
 * speculative preload of the same chunk cannot suppress the one-shot reload.
 */
export function trackRequiredChunkLoad<T>(load: () => Promise<T>): Promise<T> {
  let promise: Promise<T>;
  try {
    promise = load();
  } catch (error) {
    if (typeof error === "object" && error !== null) requiredChunkLoadErrors.add(error);
    throw error;
  }
  return promise.catch((error: unknown) => {
    if (typeof error === "object" && error !== null) requiredChunkLoadErrors.add(error);
    throw error;
  });
}

/** TanStack Router reloads by itself for a route whose chunk failed, reachable or not. */
function claimRouterReload(error: unknown) {
  if (!isChunkLoadError(error)) return;
  try {
    window.sessionStorage.setItem(`tanstack_router_reload:${(error as Error).message}`, "1");
  } catch {}
}

// Registered from the entry before main loads, so main-chunk and route-chunk failures share one decision.
export function handleChunkLoadErrors() {
  window.addEventListener("vite:preloadError", (event) => {
    const payload = (event as Event & { payload?: unknown }).payload;
    chunkLoadState.failed = true;
    claimRouterReload(payload);
    if (pendingSpeculativePreloads > 0 && typeof payload === "object" && payload !== null) {
      // Wait for the microtask checkpoint so the rejecting import's catch handler
      // can tag `payload` before deciding whether this error came from a hover preload.
      setTimeout(() => {
        if (speculativePreloadErrors.has(payload) && !requiredChunkLoadErrors.has(payload)) return;
        void recoverFromChunkLoadError();
      }, 0);
      return;
    }
    void recoverFromChunkLoadError();
  });
}
