import * as Clock from "effect/Clock";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";

// Backstop for a write path that forgets to invalidate.
const DUE_HINT_MAX_AGE_MS = 10 * 60 * 1_000;
// A sleep longer than this could overshoot a wall-clock due time after the machine sleeps.
const MAX_SLEEP_MS = 60_000;

export type DueHint = ReturnType<typeof make>;

/**
 * Remembers when a poller next has work so the scheduler sleeps until then.
 * `invalidate` after every write that can move work earlier; a run records
 * only if no write happened since it read `version`. Without a record the
 * source is polled again soon.
 */
export const make = () => {
  let version = 0;
  let hint: { readonly dueAtMs: number; readonly checkedAtMs: number } | null = null;
  let invalidated = Deferred.makeUnsafe<void>();
  const wakeAtMs = () =>
    hint === null ? null : Math.min(hint.dueAtMs, hint.checkedAtMs + DUE_HINT_MAX_AGE_MS);
  return {
    invalidate: Effect.sync(() => {
      version++;
      hint = null;
      Deferred.doneUnsafe(invalidated, Exit.void);
      invalidated = Deferred.makeUnsafe<void>();
    }),
    version: Effect.sync(() => version),
    isIdle: (nowMs: number) =>
      Effect.sync(() => {
        const wakeAt = wakeAtMs();
        return wakeAt !== null && wakeAt > nowMs;
      }),
    record: (readVersion: number, dueAtMs: number, nowMs: number) =>
      Effect.sync(() => {
        if (readVersion === version) hint = { dueAtMs, checkedAtMs: nowMs };
      }),
    /** Waits until the recorded work is due or a write invalidates the record; returns at once without one. */
    awaitDue: Effect.suspend(function wait(): Effect.Effect<void> {
      const wakeAt = wakeAtMs();
      if (hint === null || wakeAt === null) return Effect.void;
      const dueAtKnown = Number.isFinite(hint.dueAtMs);
      const signal = invalidated;
      return Clock.currentTimeMillis.pipe(
        Effect.flatMap((nowMs) => {
          if (wakeAt <= nowMs) return Effect.void;
          const delay = dueAtKnown ? Math.min(wakeAt - nowMs, MAX_SLEEP_MS) : wakeAt - nowMs;
          return Effect.raceFirst(
            Effect.sleep(Duration.millis(delay)).pipe(Effect.andThen(Effect.suspend(wait))),
            Deferred.await(signal),
          );
        }),
      );
    }),
  };
};
