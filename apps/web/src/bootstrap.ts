import { showBootError, startFailedRecently } from "./lib/bootError";
import {
  chunkLoadState,
  handleChunkLoadErrors,
  recoverFromChunkLoadError,
} from "./lib/chunkReloadGuard";
import { downloadRouteScripts, opensOnConversationRoute } from "./lib/routeScripts";

handleChunkLoadErrors();

// Safari has no Symbol.dispose, so a lowered `using` finds no disposer there and throws.
for (const name of ["dispose", "asyncDispose"] as const) {
  if (!(name in Symbol)) {
    Object.defineProperty(Symbol, name, { value: Symbol.for(`Symbol.${name}`) });
  }
}

// Effect captures a stack for each of the thousands of definitions the app evaluates, a third of
// the start. A start right after a failed one keeps its stacks for the error report.
const { stackTraceLimit } = Error;
if (!startFailedRecently()) Error.stackTraceLimit = 0;

if (opensOnConversationRoute()) downloadRouteScripts();

// Shared dev chunks need the React refresh preamble first. Catch failures before React mounts.
export const boot = import("./main")
  .finally(() => {
    Error.stackTraceLimit = stackTraceLimit;
  })
  .then(({ startup }) => startup)
  .then(downloadRouteScripts)
  .catch(async (error: unknown) => {
    if (chunkLoadState.failed && (await recoverFromChunkLoadError()) === "reloading") return;
    showBootError(error);
  });
