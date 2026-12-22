import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import { resolveThreadActivityTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import { resolveThreadState, THREAD_STATES } from "@t3tools/client-runtime/state/thread-status";
import type { ScopedThreadRef } from "@t3tools/contracts";
import type { AnyRouter } from "@tanstack/react-router";
import { Atom } from "effect/reactivity";

import { appAtomRegistry } from "../../rpc/atomRegistry";
import { environmentThreadShells } from "../../state/threads";
import { buildThreadRouteParams, resolveThreadRouteRef } from "../../threadRoutes";

/** The threads that wait on the user, the longest waiting first. */
export function resolveWaitingThreads(
  threads: ReadonlyArray<EnvironmentThreadShell>,
  options: { readonly delegatedUnderParent: ReadonlySet<string>; readonly now: string },
): ReadonlyArray<ScopedThreadRef> {
  return threads
    .filter(
      (thread) =>
        thread.archivedAt === null &&
        thread.settledOverride !== "settled" &&
        // A linked task has no row of its own; its request shows on the parent.
        !options.delegatedUnderParent.has(`${thread.environmentId}:${thread.id}`) &&
        THREAD_STATES[resolveThreadState(thread)].needsYou &&
        !effectiveSnoozed(thread, options),
    )
    .toSorted((left, right) =>
      (resolveThreadActivityTimestamp(left) ?? "").localeCompare(
        resolveThreadActivityTimestamp(right) ?? "",
      ),
    )
    .map((thread) => scopeThreadRef(thread.environmentId, thread.id));
}

/** The waiting thread after the open one, wrapping around. Null when no other thread waits. */
export function nextWaitingThread(
  waiting: ReadonlyArray<ScopedThreadRef>,
  open: ScopedThreadRef | null,
): ScopedThreadRef | null {
  const openIndex =
    open === null ? -1 : waiting.findIndex((ref) => scopedThreadKey(ref) === scopedThreadKey(open));
  const next = waiting[(openIndex + 1) % waiting.length];
  return next === undefined || (openIndex >= 0 && waiting.length === 1) ? null : next;
}

const waitingThreadsAtom = Atom.make((get) =>
  resolveWaitingThreads(get(environmentThreadShells.quietThreadShellsAtom), {
    delegatedUnderParent: get(environmentThreadShells.delegatedUnderParentAtom),
    now: new Date().toISOString(),
  }),
).pipe(Atom.withLabel("waiting-threads"));

/** A number, so what shows it renders only when it changes. */
export const waitingThreadCountAtom = Atom.map(waitingThreadsAtom, (waiting) => waiting.length);

/** Opens the next thread that waits on the user. False when no other thread does. */
export function openNextWaitingThread(router: AnyRouter): boolean {
  const next = nextWaitingThread(
    appAtomRegistry.get(waitingThreadsAtom),
    resolveThreadRouteRef(router.state.matches.at(-1)?.params ?? {}),
  );
  if (next === null) return false;
  void router.navigate({
    to: "/$environmentId/$threadId",
    params: buildThreadRouteParams(next),
  });
  return true;
}
