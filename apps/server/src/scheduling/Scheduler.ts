import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type * as Scope from "effect/Scope";
import * as Semaphore from "effect/Semaphore";

import { forkParked, withoutParentSpan } from "../serverActivation.ts";
import type { DueHint } from "./DueHint.ts";

// How soon a source runs again when it has not recorded when its next work is due.
const POLL_INTERVAL = "5 seconds";

export class Scheduler extends Context.Service<
  Scheduler,
  {
    /** With `due`, the source sleeps until its recorded due time or an invalidation. */
    readonly register: <E, R>(
      name: string,
      runDueWork: Effect.Effect<void, E, R>,
      due?: DueHint,
    ) => Effect.Effect<void, never, R | Scope.Scope>;
  }
>()("t3/scheduling/Scheduler") {}

const register: Scheduler["Service"]["register"] = Effect.fnUntraced(function* <E, R>(
  name: string,
  runDueWork: Effect.Effect<void, E, R>,
  due?: DueHint,
) {
  const scope = yield* Effect.scope;
  const context = yield* Effect.context<R>();
  const permit = yield* Semaphore.make(1);
  const run = runDueWork.pipe(
    withoutParentSpan,
    Effect.provideContext(context),
    Effect.catchCause((cause) =>
      Cause.hasInterruptsOnly(cause)
        ? Effect.void
        : Effect.logWarning("Scheduler source failed", { source: name, cause }),
    ),
    permit.withPermitsIfAvailable(1),
    Effect.forkIn(scope),
    Effect.asVoid,
  );
  // Due work waits for startup recovery, which would cancel runs it started.
  yield* forkParked(
    run.pipe(
      Effect.andThen(Effect.sleep(POLL_INTERVAL)),
      Effect.andThen(due?.awaitDue ?? Effect.void),
      Effect.forever,
    ),
  );
});

export const layer = Layer.succeed(Scheduler, Scheduler.of({ register }));
