import { VcsProcessSpawnError } from "@t3tools/contracts";
import * as PlatformError from "effect/PlatformError";
import * as Schema from "effect/Schema";

const isVcsProcessSpawnError = Schema.is(VcsProcessSpawnError);

/** The spawner checks cwd first, so ChildProcess NotFound identifies the executable. */
export function isMissingExecutable(error: unknown): boolean {
  return (
    isVcsProcessSpawnError(error) &&
    PlatformError.isPlatformError(error.cause) &&
    error.cause.reason._tag === "NotFound" &&
    error.cause.reason.module === "ChildProcess"
  );
}
