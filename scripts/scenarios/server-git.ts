import { expect } from "e2e";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

import { T3_HOME } from "../e2e.config.ts";
import { rpcClient, runPromise } from "./t3.ts";

/**
 * Waits until the server launches a git wrapper that writes `used` when it runs. On macOS the server
 * keeps the git it resolved for a PATH for 30 seconds (`resolveMacosGit` in
 * `packages/shared/src/shell.ts`), so a wrapper written after its last lookup is skipped until then.
 */
export const waitForServerGit = (baseUrl: string, cwd: string, used: string) =>
  runPromise(
    Effect.gen(function* () {
      const client = yield* rpcClient(T3_HOME, baseUrl);
      const fs = yield* FileSystem.FileSystem;
      const ran = Effect.gen(function* () {
        yield* client["vcs.refreshStatus"]({ cwd });
        return yield* fs.exists(used);
      });
      yield* Effect.promise(() =>
        expect
          .poll(() => runPromise(ran), {
            timeout: 45_000,
            interval: 1_000,
            message: "The server runs the git wrapper the scenario installed",
          })
          .toBe(true),
      );
    }).pipe(Effect.scoped),
  );
