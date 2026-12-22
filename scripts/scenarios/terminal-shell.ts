import type { Browser } from "@e2e-dev/web";
import { expect, type Locator } from "e2e";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

import { runPromise } from "./t3.ts";

/**
 * Types into a terminal until its shell answers. Input sent before the shell runs is dropped, so the
 * line is retyped until it lands. Ctrl+C first clears a line that lost its beginning: an opening
 * quote gone with it would make the shell read every later line as one string.
 */
export async function waitForShell(
  browser: Browser,
  terminal: Locator,
  project: string,
  timeout = 30_000,
) {
  const answer = Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    return yield* fs.readFileString(`${project}/shell-ready`);
  }).pipe(Effect.orElseSucceed(() => ""));
  await expect
    .poll(
      async () => {
        await terminal.focus();
        await browser.keyboard.press("Control+c");
        await browser.keyboard.type(`echo ready > '${project}/shell-ready'`);
        await browser.keyboard.press("Enter");
        return runPromise(answer);
      },
      { timeout },
    )
    .toBe("ready\n");
}
