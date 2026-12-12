import type { ServerProvider } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as Fiber from "effect/Fiber";
import * as PubSub from "effect/PubSub";
import * as Ref from "effect/Ref";
import * as Stream from "effect/Stream";
import * as Semaphore from "effect/Semaphore";

import { applyUsageLimitsUpdate, resolveUsageLimitsAfterProbe } from "./usageLimits.ts";
import type { ManagedServerProvider } from "./snapshot.ts";

interface ProviderSnapshotState {
  readonly snapshot: ServerProvider;
  readonly enrichmentGeneration: number;
  readonly checked: boolean;
}

function withUsageLimits(
  snapshot: ServerProvider,
  usageLimits: ServerProvider["usageLimits"],
): ServerProvider {
  if (snapshot.usageLimits === usageLimits) {
    return snapshot;
  }
  const { usageLimits: _previous, ...rest } = snapshot;
  return usageLimits ? { ...rest, usageLimits } : rest;
}

export const makeManagedServerProvider = Effect.fn("makeManagedServerProvider")(function* (input: {
  readonly initialSnapshot: Effect.Effect<ServerProvider>;
  readonly checkProvider: Effect.Effect<ServerProvider>;
  readonly enrichSnapshot?: (input: {
    readonly snapshot: ServerProvider;
    readonly getSnapshot: Effect.Effect<ServerProvider>;
    readonly publishSnapshot: (snapshot: ServerProvider) => Effect.Effect<void>;
  }) => Effect.Effect<void>;
}) {
  const refreshSemaphore = yield* Semaphore.make(1);
  const changesPubSub = yield* Effect.acquireRelease(
    PubSub.unbounded<ServerProvider>(),
    PubSub.shutdown,
  );
  const initialSnapshot = yield* input.initialSnapshot;
  const snapshotStateRef = yield* Ref.make<ProviderSnapshotState>({
    snapshot: initialSnapshot,
    enrichmentGeneration: 0,
    checked: false,
  });
  const enrichmentFiberRef = yield* Ref.make<Fiber.Fiber<void, unknown> | null>(null);
  const scope = yield* Effect.scope;

  const publishEnrichedSnapshot = Effect.fn("publishEnrichedSnapshot")(function* (
    generation: number,
    nextSnapshot: ServerProvider,
  ) {
    const snapshotToPublish = yield* Ref.modify(snapshotStateRef, (state) => {
      if (state.enrichmentGeneration !== generation) {
        return [null, state] as const;
      }
      // Enrichment must not revert usage updates newer than its input snapshot.
      const merged = withUsageLimits(nextSnapshot, state.snapshot.usageLimits);
      if (Equal.equals(state.snapshot, merged)) {
        return [null, state] as const;
      }
      return [
        merged,
        { ...state, snapshot: merged, checked: state.checked || merged.installed },
      ] as const;
    });
    if (snapshotToPublish === null) {
      return;
    }
    yield* PubSub.publish(changesPubSub, snapshotToPublish);
  });

  const restartSnapshotEnrichment = Effect.fn("restartSnapshotEnrichment")(function* (
    snapshot: ServerProvider,
    generation: number,
  ) {
    const previousFiber = yield* Ref.getAndSet(enrichmentFiberRef, null);
    if (previousFiber) yield* Fiber.interrupt(previousFiber);
    if (!input.enrichSnapshot || !snapshot.enabled) return;
    const fiber = yield* Effect.interruptible(
      input.enrichSnapshot({
        snapshot,
        getSnapshot: Ref.get(snapshotStateRef).pipe(Effect.map((state) => state.snapshot)),
        publishSnapshot: (nextSnapshot) => publishEnrichedSnapshot(generation, nextSnapshot),
      }),
    ).pipe(Effect.ignoreCause({ log: true }), Effect.forkIn(scope));
    yield* Ref.set(enrichmentFiberRef, fiber);
  });

  const applySnapshot = Effect.fn("applySnapshot")(function* (read: Effect.Effect<ServerProvider>) {
    // A probe without usage must not erase a report published while its I/O was in flight.
    const usageBeforeProbe = (yield* Ref.get(snapshotStateRef)).snapshot.usageLimits;
    const probedSnapshot = yield* read;
    const nextSnapshot = yield* Effect.uninterruptibleMask((restore) =>
      Effect.gen(function* () {
        const { snapshot, generation } = yield* Ref.modify(snapshotStateRef, (state) => {
          const nextGeneration = input.enrichSnapshot
            ? state.enrichmentGeneration + 1
            : state.enrichmentGeneration;
          // Failed reads retain limits only for the same account and original workspace.
          const previous = state.snapshot.auth;
          const differs = (a: string | undefined, b: string | undefined) =>
            a !== undefined && b !== undefined && a !== b;
          const switchedAccount =
            differs(probedSnapshot.auth.email?.toLowerCase(), previous.email?.toLowerCase()) ||
            (probedSnapshot.auth.workspaceId !== undefined &&
              probedSnapshot.auth.workspaceId !== previous.workspaceId);
          const usageLimits = switchedAccount
            ? probedSnapshot.usageLimits
            : probedSnapshot.usageLimits === undefined &&
                state.snapshot.usageLimits !== usageBeforeProbe
              ? state.snapshot.usageLimits
              : resolveUsageLimitsAfterProbe({
                  published: state.snapshot.usageLimits,
                  probed: probedSnapshot.usageLimits,
                });
          const workspaceId =
            usageLimits === probedSnapshot.usageLimits
              ? undefined
              : state.snapshot.auth.workspaceId;
          const next = withUsageLimits(
            workspaceId && !probedSnapshot.auth.workspaceId
              ? { ...probedSnapshot, auth: { ...probedSnapshot.auth, workspaceId } }
              : probedSnapshot,
            usageLimits,
          );
          return [
            { snapshot: next, generation: nextGeneration },
            {
              snapshot: next,
              enrichmentGeneration: nextGeneration,
              checked: true,
            },
          ] as const;
        });
        yield* PubSub.publish(changesPubSub, snapshot);
        yield* restore(restartSnapshotEnrichment(snapshot, generation));
        return snapshot;
      }),
    );
    return nextSnapshot;
  }, refreshSemaphore.withPermits(1));

  // Providers call this on every token-usage tick, usually without changing the snapshot.
  const applyUsageLimits: ManagedServerProvider["applyUsageLimits"] = Effect.fnUntraced(
    function* (update) {
      const snapshotToPublish = yield* Ref.modify(snapshotStateRef, (state) => {
        const previous = state.snapshot.usageLimits;
        const usageLimits = applyUsageLimitsUpdate({
          previous,
          update,
          checkedAt: update.checkedAt,
        });
        if (usageLimits === previous) return [null, state] as const;
        const snapshot = withUsageLimits(state.snapshot, usageLimits);
        return [snapshot, { ...state, snapshot }] as const;
      });
      if (snapshotToPublish !== null) {
        yield* PubSub.publish(changesPubSub, snapshotToPublish);
      }
    },
  );

  // A session can report its models and commands before anyone opens provider settings.
  yield* restartSnapshotEnrichment(initialSnapshot, 0);

  return {
    getSnapshot: Ref.get(snapshotStateRef).pipe(Effect.map((state) => state.snapshot)),
    isAwaitingFirstCheck: Ref.get(snapshotStateRef).pipe(Effect.map((state) => !state.checked)),
    refresh: applySnapshot(input.checkProvider),
    applySession: applySnapshot,
    applyUsageLimits,
    get streamChanges() {
      return Stream.fromPubSub(changesPubSub);
    },
  } satisfies ManagedServerProvider & { applySession: typeof applySnapshot };
});
