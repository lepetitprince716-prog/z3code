import type {
  OrchestrationV2RuntimeRequest,
  ProjectId,
  ProviderRequestKind,
  RuntimeRequestId,
  ScopedThreadRef,
} from "@t3tools/contracts";
import { isProviderNativeSubagentThread } from "@t3tools/contracts";
import { backgroundWorkNeedsUserAction } from "@t3tools/shared/orchestrationV2PendingBackgroundWork";
import * as DateTime from "effect/DateTime";
import { Atom } from "effect/reactivity";

import { deadlineStore } from "../clock.ts";
import { arrayElementsEqual, threadKey } from "./entities.ts";
import type { EnvironmentThreadShell } from "./models.ts";
import { sameData } from "./sameData.ts";
import type {
  PendingThreadRequests,
  ThreadPendingApproval,
  ThreadPendingUserInput,
} from "./threadRequests.ts";
import { effectiveSnoozed } from "./threadSettled.ts";
import { isShownUnderParent, subagentRequest } from "./threadShell.ts";
import { resolveThreadState } from "./threadStatus.ts";
import { visibilityParentKey } from "./threadTagFilter.ts";

/** What a thread wants from the user. An `action` has no request to answer: it is done elsewhere. */
export type WaitingAsk =
  | {
      readonly kind: "approval";
      readonly requestId: RuntimeRequestId;
      readonly requestKind: ProviderRequestKind;
    }
  | { readonly kind: "question"; readonly requestId: RuntimeRequestId }
  | { readonly kind: "plan" }
  | { readonly kind: "action"; readonly description: string | null };

/** One thread that waits on the user. */
export interface WaitingItem {
  readonly thread: ScopedThreadRef;
  readonly projectId: ProjectId;
  readonly title: string;
  readonly ask: WaitingAsk;
  /** When it began to wait. */
  readonly since: string;
  readonly worktreePath: string | null;
  /** The listed thread it works for, when it has no row of its own. */
  readonly parentTitle: string | null;
}

const shellKey = (thread: EnvironmentThreadShell) =>
  threadKey({ environmentId: thread.environmentId, threadId: thread.id });

/** What the thread itself asks. A request of a child is the child's own item. */
function waitingAsk(thread: EnvironmentThreadShell, underParent: boolean) {
  const { source } = thread;
  const request = source.pendingRuntimeRequest;
  const sideChat = thread.lineage.sideChat === true;
  if (underParent && !sideChat) {
    const asks = subagentRequest(source);
    // The agent that started a subagent answers its questions, except what only a person can.
    const userOnly =
      request?.userOnly === true || backgroundWorkNeedsUserAction(thread.pendingBackgroundTasks);
    if (asks === null || (asks === "user_input" && !userOnly)) return null;
  }
  if (request !== null && request.kind !== "auth_refresh") {
    const since = DateTime.formatIso(request.createdAt);
    if (request.kind === "dynamic_tool_call" || request.userOnly === true) {
      return { since, ask: { kind: "action", description: null } } as const;
    }
    return request.kind === "user_input"
      ? ({ since, ask: { kind: "question", requestId: request.id } } as const)
      : ({
          since,
          ask: { kind: "approval", requestId: request.id, requestKind: request.kind },
        } as const);
  }
  const task = thread.pendingBackgroundTasks.find((entry) => entry.needsUserAction === true);
  if (task !== undefined) {
    return {
      since: task.needsUserActionAt ?? thread.updatedAt,
      ask: { kind: "action", description: task.description ?? null },
    } as const;
  }
  // A subagent's plan is for the agent that started it.
  if (
    (!underParent || sideChat) &&
    resolveThreadState({ ...thread, pendingSubagentRequest: null }) === "plan"
  ) {
    return {
      since: thread.latestRun?.completedAt ?? thread.updatedAt,
      ask: { kind: "plan" },
    } as const;
  }
  return null;
}

/** The threads that wait on the user, each for its own request, the longest waiting first. */
export function resolveWaitingItems(
  threads: ReadonlyArray<EnvironmentThreadShell>,
  options: { readonly delegatedUnderParent: ReadonlySet<string>; readonly now: string },
): ReadonlyArray<WaitingItem> {
  const items: WaitingItem[] = [];
  let byKey: ReadonlyMap<string, EnvironmentThreadShell> | undefined;
  const parentOf = (thread: EnvironmentThreadShell) => {
    byKey ??= new Map(threads.map((entry) => [shellKey(entry), entry]));
    const key = visibilityParentKey(thread.environmentId, thread.source);
    return key === null ? undefined : byKey.get(key);
  };
  const isPutAway = (thread: EnvironmentThreadShell) =>
    thread.archivedAt !== null || thread.settledOverride === "settled";
  const isUnderParent = (thread: EnvironmentThreadShell) =>
    isShownUnderParent(
      { environmentId: thread.environmentId, threadId: thread.id },
      thread.lineage,
      options.delegatedUnderParent,
    );
  for (const thread of threads) {
    if (isPutAway(thread) || isProviderNativeSubagentThread(thread.source)) continue;
    const underParent = isUnderParent(thread);
    const waiting = waitingAsk(thread, underParent);
    if (waiting === null) continue;
    if (effectiveSnoozed({ ...thread, pendingSubagentRequest: null }, options)) continue;
    const family = new Set([thread]);
    let listed: EnvironmentThreadShell | undefined = thread;
    while (listed !== undefined && !isPutAway(listed) && isUnderParent(listed)) {
      listed = parentOf(listed);
      if (listed === undefined || family.has(listed)) break;
      family.add(listed);
    }
    if (listed !== undefined && isPutAway(listed)) continue;
    items.push({
      thread: { environmentId: thread.environmentId, threadId: thread.id },
      projectId: thread.projectId,
      title: thread.title,
      ask: waiting.ask,
      since: waiting.since,
      worktreePath: thread.worktreePath,
      parentTitle: listed === undefined || listed === thread ? null : listed.title,
    });
  }
  return items.toSorted((left, right) => left.since.localeCompare(right.since));
}

export function createWaitingItemsAtom(input: {
  readonly threadShellsAtom: Atom.Atom<ReadonlyArray<EnvironmentThreadShell>>;
  readonly delegatedUnderParentAtom: Atom.Atom<ReadonlySet<string>>;
}) {
  let previous: ReadonlyArray<WaitingItem> = [];
  return Atom.make((get) => {
    const threads = get(input.threadShellsAtom);
    // @effect-diagnostics-next-line globalDate:off -- A snooze ends at a wall-clock time.
    const now = new Date();
    const next = resolveWaitingItems(threads, {
      delegatedUnderParent: get(input.delegatedUnderParentAtom),
      now: now.toISOString(),
    });
    const wakeTimes = threads
      .map((thread) => Date.parse(thread.snoozedUntil ?? ""))
      .filter((wakeAt) => wakeAt > now.getTime());
    get.addFinalizer(deadlineStore(Math.min(...wakeTimes)).subscribe(() => get.refreshSelf()));
    if (!sameData(previous, next)) previous = next;
    return previous;
  }).pipe(Atom.withLabel("waiting-items"));
}

export type WaitingOutcome =
  | { readonly kind: "approved" | "declined" }
  | { readonly kind: "answered"; readonly answer: string }
  /** It no longer waits, and nobody decided: the turn ended, or the thread moved on. */
  | { readonly kind: "gone" }
  /** Its request still waits, but the thread was put away: snoozed, settled or archived. */
  | { readonly kind: "away" };

/** One line of the window that gathers what waits. It keeps its place once it is settled. */
export interface WaitingRow {
  readonly key: string;
  readonly item: WaitingItem;
  /** The request it shows, once the thread's details are here. */
  readonly approval: ThreadPendingApproval | null;
  readonly question: ThreadPendingUserInput | null;
  readonly outcome: WaitingOutcome | null;
}

type ResolvedRequest = Pick<OrchestrationV2RuntimeRequest, "status" | "decision" | "answers">;

function answerText(
  question: ThreadPendingUserInput,
  answers: NonNullable<ResolvedRequest["answers"]>,
) {
  return question.questions
    .flatMap(({ id, options }) => {
      const answer: unknown = answers[id];
      return (Array.isArray(answer) ? answer : [answer]).flatMap((value) =>
        typeof value === "string" && value.trim() !== ""
          ? [options.find((option) => (option.value ?? option.label) === value)?.label ?? value]
          : [],
      );
    })
    .join(", ");
}

function outcomeOf(row: WaitingRow, request: ResolvedRequest | undefined): WaitingOutcome {
  if (request?.decision !== undefined) {
    const declined = request.decision === "decline" || request.decision === "cancel";
    return { kind: declined ? "declined" : "approved" };
  }
  return row.question !== null && request?.status === "resolved" && request.answers !== undefined
    ? { kind: "answered", answer: answerText(row.question, request.answers) }
    : { kind: "gone" };
}

const oldestFirst = (left: { createdAt: string }, right: { createdAt: string }) =>
  left.createdAt.localeCompare(right.createdAt);

function advanceRow(
  row: WaitingRow,
  item: WaitingItem | undefined,
  requests: PendingThreadRequests | null,
  readRequest: (requestId: RuntimeRequestId) => ResolvedRequest | undefined,
): WaitingRow {
  const shown = row.approval ?? row.question;
  if (shown === null) {
    const { kind } = row.item.ask;
    if (item === undefined) return { ...row, outcome: { kind: "gone" } };
    if (kind === "plan" || kind === "action") {
      return item.ask.kind === kind ? { ...row, item } : { ...row, outcome: { kind: "gone" } };
    }
    const approval = requests?.approvals.toSorted(oldestFirst)[0] ?? null;
    const question =
      approval === null ? (requests?.userInputs.toSorted(oldestFirst)[0] ?? null) : null;
    return { ...row, item, approval, question };
  }
  if (requests === null) return item === undefined ? { ...row, outcome: { kind: "away" } } : row;
  const approval =
    requests.approvals.find((request) => request.requestId === row.approval?.requestId) ?? null;
  const question =
    requests.userInputs.find((request) => request.requestId === row.question?.requestId) ?? null;
  if (approval === null && question === null) {
    return { ...row, outcome: outcomeOf(row, readRequest(shown.requestId)) };
  }
  if (item === undefined) return { ...row, outcome: { kind: "away" } };
  // Back again, it waits in a new row: this line keeps its place.
  return row.outcome === null
    ? { ...row, item, approval, question }
    : { ...row, outcome: { kind: "gone" } };
}

/**
 * The rows of one opening of the window. A settled row stays where it is and what comes later
 * joins at the end, so nothing moves under the pointer. A thread shows one request at a time,
 * its oldest; the next one is a new row.
 */
export function createWaitingRowsAtom(input: {
  readonly waitingItemsAtom: Atom.Atom<ReadonlyArray<WaitingItem>>;
  readonly pendingRequestsAtom: (ref: ScopedThreadRef) => Atom.Atom<PendingThreadRequests | null>;
  readonly runtimeRequestsAtom: (
    ref: ScopedThreadRef,
  ) => Atom.Atom<ReadonlyArray<OrchestrationV2RuntimeRequest>>;
}) {
  let previous: ReadonlyArray<WaitingRow> = [];
  let sequence = 0;
  return Atom.make((get) => {
    const items = new Map(
      get(input.waitingItemsAtom).map((item) => [threadKey(item.thread), item] as const),
    );
    let rows = previous.map((row) => {
      if (row.outcome !== null && row.outcome.kind !== "away") return row;
      const { thread, ask } = row.item;
      const hasCard = ask.kind === "approval" || ask.kind === "question";
      const next = advanceRow(
        row,
        items.get(threadKey(thread)),
        // Only a thread that still waits needs a detail subscription.
        hasCard ? get(input.pendingRequestsAtom(thread)) : null,
        (requestId) =>
          get(input.runtimeRequestsAtom(thread)).find((request) => request.id === requestId),
      );
      return sameData(row, next) ? row : next;
    });
    const open = new Set(
      rows.flatMap((row) => (row.outcome === null ? [threadKey(row.item.thread)] : [])),
    );
    const settled = new Set(
      rows.flatMap((row) =>
        row.outcome === null ? [] : [(row.approval ?? row.question)?.requestId],
      ),
    );
    const added: WaitingRow[] = [];
    for (const [key, item] of items) {
      if (open.has(key)) continue;
      if ("requestId" in item.ask && settled.has(item.ask.requestId)) {
        // The list can hear of an answer after the thread did.
        const { requestId } = item.ask;
        const requests = get(input.pendingRequestsAtom(item.thread));
        const pending = [...(requests?.approvals ?? []), ...(requests?.userInputs ?? [])];
        if (!pending.some((request) => request.requestId === requestId)) continue;
      }
      const row = {
        key: `${key}:${(sequence += 1)}`,
        item,
        approval: null,
        question: null,
        outcome: null,
      };
      added.push(
        "requestId" in item.ask
          ? advanceRow(row, item, get(input.pendingRequestsAtom(item.thread)), () => undefined)
          : row,
      );
    }
    // A window that stays open starts over once everything in it is settled.
    if (added.length > 0 && open.size === 0) rows = [];
    const next = [...rows, ...added];
    if (!arrayElementsEqual(previous, next)) previous = next;
    return previous;
  }).pipe(Atom.setIdleTTL(0), Atom.withLabel("waiting-rows"));
}
