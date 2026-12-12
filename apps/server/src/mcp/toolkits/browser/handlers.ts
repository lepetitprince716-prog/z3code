import { type BrowserBackendError, OrchestratorMcpFailure } from "@t3tools/contracts";
import { BROWSER_USER_CONTROL_NOTE } from "@t3tools/shared/toolOutput";
import * as Effect from "effect/Effect";

import * as BrowserBackend from "../../../browser/BrowserBackend.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { BrowserToolkit } from "./tools.ts";

const DEFAULT_TIMEOUT_MS = 120_000;

const failure = (message: string) =>
  new OrchestratorMcpFailure({ code: "orchestration_error", message });

const backendFailure = <A, R>(effect: Effect.Effect<A, BrowserBackendError, R>) =>
  effect.pipe(
    Effect.catchTags({
      BrowserBackendError: (error) => Effect.fail(failure(error.message)),
    }),
  );

export const layer = McpToolAccess.toLayer(BrowserToolkit, {
  browser: McpToolAccess.actsAsCaller(({ script, timeoutMs }) =>
    Effect.gen(function* () {
      const scope = yield* McpInvocationContext.McpInvocationContext.pipe(
        Effect.flatMap((current) => McpInvocationContext.requireThreadScope(current, "browser")),
      );
      const browser = yield* BrowserBackend.BrowserBackend;
      const result = yield* browser
        .runScript({
          threadId: scope.thread.threadId,
          script,
          timeoutMs: timeoutMs ?? DEFAULT_TIMEOUT_MS,
        })
        .pipe(backendFailure);
      switch (result._tag) {
        case "Completed":
          return { output: result.output, screenshots: result.screenshots };
        case "UserInControl":
          return {
            output: `${BROWSER_USER_CONTROL_NOTE}, "${result.spaceName}", in ego lite. Wait until they say you may continue (they may already have), then start your next script by taking it back with the call the output below names, or \`task = await takeOverTaskSpace("${result.spaceName}");\` if it names none.\n\n${result.output}`,
            screenshots: result.screenshots,
          };
        case "TimedOut":
          return yield* failure(`The script ran past ${result.timeoutMs} ms and was stopped.`);
        case "Unreachable":
          return yield* failure(`Couldn't reach ego lite.\n${result.output}`);
        case "Failed":
          return yield* failure(result.output);
      }
    }),
  ),
  browser_guide: McpToolAccess.readsAsCaller(({ topic }) =>
    BrowserBackend.BrowserBackend.pipe(
      Effect.flatMap((browser) => browser.guide(topic)),
      backendFailure,
    ),
  ),
});
