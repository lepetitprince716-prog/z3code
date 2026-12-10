import { WorkerPoolContext, useWorkerPool } from "@pierre/diffs/react";
import { WorkerPoolManager } from "@pierre/diffs/worker";
import DiffsWorker from "@pierre/diffs/worker/worker.js?worker";
import * as Schema from "effect/Schema";
import { T } from "gt-react";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { getRenderedAppearance, subscribeRenderedAppearance } from "../../hooks/useTheme";
import { resolveDiffThemeName } from "../../lib/diffRendering";
import { PREFERRED_HIGHLIGHTER } from "../../lib/syntaxHighlighting";
import { subscribeToThemeSyntax } from "../../themePalette";

export class CodeHighlightWorkerError extends Schema.TaggedError<CodeHighlightWorkerError>()(
  "CodeHighlightWorkerError",
  {
    operation: Schema.Literals(["create-worker", "get-render-options", "set-render-options"]),
    themeName: Schema.String,
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return `Diff worker operation ${this.operation} failed for theme ${this.themeName}.`;
  }
}

const CODE_HIGHLIGHT_WORKER_IDLE_TTL_MS = 30_000;
function resolveCodeHighlightWorkerPoolSize() {
  const cores =
    typeof navigator === "undefined" ? 4 : Math.max(1, navigator.hardwareConcurrency || 4);
  return Math.max(2, Math.min(6, Math.floor(cores / 2)));
}
let sharedWorkerPool:
  | {
      readonly pool: WorkerPoolManager;
      readonly unsubscribeTheme: () => void;
      consumers: number;
      idleTimer: ReturnType<typeof setTimeout> | undefined;
    }
  | undefined;

function applyCodeHighlightWorkerTheme(pool: WorkerPoolManager) {
  const themeName = resolveDiffThemeName(getRenderedAppearance());
  let operation: CodeHighlightWorkerError["operation"] = "get-render-options";
  void (async () => {
    try {
      const current = pool.getDiffRenderOptions();
      if (current.theme === themeName) return;
      operation = "set-render-options";
      await pool.setRenderOptions({ ...current, theme: themeName });
    } catch (cause) {
      console.error(new CodeHighlightWorkerError({ operation, themeName, cause }));
    }
  })();
}

// The pool follows the rendered appearance for as long as it lives, so it never depends on a
// mounted provider to carry a theme change across.
function createCodeHighlightWorkerPool(poolSize: number) {
  const themeName = resolveDiffThemeName(getRenderedAppearance());
  const pool = new WorkerPoolManager(
    {
      workerFactory: () => {
        try {
          return new DiffsWorker();
        } catch (cause) {
          throw new CodeHighlightWorkerError({ operation: "create-worker", themeName, cause });
        }
      },
      poolSize,
      totalASTLRUCacheSize: 240,
    },
    {
      theme: themeName,
      preferredHighlighter: PREFERRED_HIGHLIGHTER,
      tokenizeMaxLineLength: 1_000,
      useTokenTransformer: true,
    },
  );
  const unsubscribeAppearance = subscribeRenderedAppearance(() =>
    applyCodeHighlightWorkerTheme(pool),
  );
  const unsubscribeSyntax = subscribeToThemeSyntax(() => applyCodeHighlightWorkerTheme(pool));
  return {
    pool,
    unsubscribeTheme: () => {
      unsubscribeAppearance();
      unsubscribeSyntax();
    },
    consumers: 0,
    idleTimer: undefined,
  };
}

function acquireCodeHighlightWorkerPool(poolSize: number) {
  const entry = (sharedWorkerPool ??= createCodeHighlightWorkerPool(poolSize));
  clearTimeout(entry.idleTimer);
  entry.idleTimer = undefined;
  entry.consumers += 1;
  return entry;
}

// Plain-text views do not queue a highlight task that could retry a blank first render.
function CodeHighlightWorkerReady({ children }: { children?: ReactNode }) {
  const ready = useCodeHighlightWorkerPoolReady(useWorkerPool());
  return ready ? (
    children
  ) : (
    <div
      role="status"
      className="flex min-h-0 flex-1 items-center justify-center p-4 text-xs text-muted-foreground"
    >
      <T>Loading code...</T>
    </div>
  );
}

export function useCodeHighlightWorkerPoolReady(workerPool: WorkerPoolManager | undefined) {
  const [readyPool, setReadyPool] = useState<WorkerPoolManager>();
  const ready = workerPool
    ? readyPool === workerPool || workerPool.isInitialized() || !workerPool.isWorkingPool()
    : typeof window === "undefined";

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- initializes the code highlighting worker pool and marks it ready when its async startup settles
  useEffect(() => {
    if (ready || !workerPool) return;

    let mounted = true;
    const finish = () => {
      if (mounted) setReadyPool(workerPool);
    };
    void workerPool.initialize().then(finish, finish);
    return () => {
      mounted = false;
    };
  }, [ready, workerPool]);

  return ready;
}

// Module-level so the subscribe identity is stable: a new one would release and reacquire
// the shared pool on every render.
function subscribeSharedWorkerPool(onStoreChange: () => void) {
  if (typeof window === "undefined") return () => {};
  const entry = acquireCodeHighlightWorkerPool(resolveCodeHighlightWorkerPoolSize());
  onStoreChange();
  return () => {
    entry.consumers -= 1;
    if (entry.consumers !== 0) return;
    entry.idleTimer = setTimeout(() => {
      entry.idleTimer = undefined;
      entry.unsubscribeTheme();
      entry.pool.terminate();
      if (sharedWorkerPool === entry) sharedWorkerPool = undefined;
    }, CODE_HIGHLIGHT_WORKER_IDLE_TTL_MS);
  };
}

export function useCodeHighlightWorkerPool() {
  return useSyncExternalStore(
    subscribeSharedWorkerPool,
    () => sharedWorkerPool?.pool,
    () => undefined,
  );
}

export function CodeHighlightWorkerPoolProvider({ children }: { children?: ReactNode }) {
  const workerPool = useCodeHighlightWorkerPool();

  return (
    <WorkerPoolContext value={workerPool}>
      <CodeHighlightWorkerReady>{children}</CodeHighlightWorkerReady>
    </WorkerPoolContext>
  );
}
