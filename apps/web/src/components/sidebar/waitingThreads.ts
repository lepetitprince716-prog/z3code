import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import type { AnyRouter } from "@tanstack/react-router";
import { Atom } from "effect/reactivity";

import { resolveThreadOpenRoute } from "../../lib/sideChatPane";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { readThreadShell } from "../../state/entities";
import { waitingItemsAtom } from "../../state/threads";
import { buildThreadRouteParams, resolveThreadRouteRef } from "../../threadRoutes";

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

/** A number, so what shows it renders only when it changes. */
export const waitingThreadCountAtom = Atom.map(waitingItemsAtom, (waiting) => waiting.length);

/** Opens a waiting thread where it is answered: a side chat beside its parent. */
export function openWaitingThread(router: AnyRouter, ref: ScopedThreadRef): void {
  void router.navigate({
    to: "/$environmentId/$threadId",
    params: buildThreadRouteParams(resolveThreadOpenRoute(ref, readThreadShell(ref))),
  });
}

/** A side chat has no page of its own, so its parent's page stands for it. */
function isOnPage(ref: ScopedThreadRef, page: ScopedThreadRef): boolean {
  const lineage = readThreadShell(ref)?.lineage;
  const shownOn =
    lineage?.sideChat === true && lineage.parentThreadId !== null
      ? scopeThreadRef(ref.environmentId, lineage.parentThreadId)
      : ref;
  return scopedThreadKey(shownOn) === scopedThreadKey(page);
}

/** Opens the next thread that waits on the user. False when no other thread does. */
export function openNextWaitingThread(router: AnyRouter): boolean {
  const waiting = appAtomRegistry.get(waitingItemsAtom).map((item) => item.thread);
  const page = resolveThreadRouteRef(router.state.matches.at(-1)?.params ?? {});
  const open = page === null ? null : (waiting.find((ref) => isOnPage(ref, page)) ?? null);
  const next = nextWaitingThread(waiting, open);
  if (next === null) return false;
  openWaitingThread(router, next);
  return true;
}
