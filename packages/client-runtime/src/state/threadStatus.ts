import { msg, type Msg } from "gt-i18n";

import { resolveThreadConnectionStatus, type EnvironmentThreadShell } from "./models.ts";
import { hasUnseenRunFailure } from "./threadSettled.ts";

export type ThreadListStatus =
  | "connecting"
  | "reconnecting"
  | "offline"
  | "approval"
  | "input"
  | "preparing"
  | "working"
  | "waiting"
  | "failed"
  | "limited"
  | "ready";

export type ThreadListStatusInput = Pick<
  EnvironmentThreadShell,
  | "hasPendingApprovals"
  | "hasPendingUserInput"
  | "pendingSubagentRequest"
  | "runtime"
  | "blockedOnThreadWait"
  | "connectionPhase"
  | "remoteWorking"
> & {
  readonly pendingBackgroundTasks?: EnvironmentThreadShell["pendingBackgroundTasks"] | undefined;
};

export type ThreadUnseenCompletionInput = Pick<EnvironmentThreadShell, "latestRun"> & {
  readonly lastVisitedAt?: string | null | undefined;
};

export type ThreadListRowStatusInput = ThreadListStatusInput & ThreadUnseenCompletionInput;

export function hasUnseenCompletion(thread: ThreadUnseenCompletionInput): boolean {
  const completedAt = thread.latestRun?.completedAt;
  if (!completedAt) return false;
  if (thread.latestRun?.status === "interrupted" || thread.latestRun?.status === "cancelled") {
    return false;
  }
  const completedAtMs = Date.parse(completedAt);
  if (Number.isNaN(completedAtMs)) return false;
  if (!thread.lastVisitedAt) return false;
  const lastVisitedAtMs = Date.parse(thread.lastVisitedAt);
  if (Number.isNaN(lastVisitedAtMs)) return true;
  return completedAtMs > lastVisitedAtMs;
}

export function resolveThreadListStatus(thread: ThreadListStatusInput): ThreadListStatus {
  if (thread.hasPendingApprovals || thread.pendingSubagentRequest === "approval") {
    return "approval";
  }
  if (thread.hasPendingUserInput || thread.pendingSubagentRequest === "user_input") {
    return "input";
  }
  const connectionStatus = resolveThreadConnectionStatus(thread);
  if (connectionStatus !== null) return connectionStatus;
  if (thread.runtime?.status === "running" && thread.blockedOnThreadWait === true) {
    return "waiting";
  }
  if (thread.runtime?.status === "preparing") {
    return "preparing";
  }
  if (
    thread.runtime !== null &&
    ["queued", "starting", "running", "waiting"].includes(thread.runtime.status)
  ) {
    return "working";
  }
  if (thread.runtime?.status === "idle") {
    return "waiting";
  }
  if (thread.remoteWorking) return "working";
  if (thread.runtime?.status === "failed") {
    return thread.runtime.lastErrorClass === "usage_limit" ? "limited" : "failed";
  }
  return "ready";
}

/** Row status: a failure the user has already opened settles to ready, like Done. */
export function resolveThreadListRowStatus(thread: ThreadListRowStatusInput): ThreadListStatus {
  const status = resolveThreadListStatus(thread);
  // A runtime failure without a failed run has nothing to date it, so it stays.
  if (status !== "failed" || thread.latestRun?.status !== "failed") return status;
  return hasUnseenRunFailure(thread) ? status : "ready";
}

export type ThreadStateMark = "dot" | "pulse" | "alert" | "limit" | "snooze" | "connection";
export type ThreadStateTone = "attention" | "unread" | "running" | "error" | "muted";

export interface ThreadStatePresentation {
  readonly label: string | Msg;
  readonly mark: ThreadStateMark | null;
  readonly tone: ThreadStateTone;
  /** What stands in the status slot: the word, how long it has run, or when it last moved. */
  readonly detail: "word" | "elapsed" | "time";
  /** The user's turn. Only these wear the attention colour and count as waiting. */
  readonly needsYou: boolean;
  /** The title stands out until the user has dealt with it. */
  readonly emphasized: boolean;
}

const needsYou = {
  mark: "dot",
  tone: "attention",
  detail: "word",
  needsYou: true,
  emphasized: true,
} as const;
const busy = {
  mark: "pulse",
  tone: "running",
  detail: "elapsed",
  needsYou: false,
  emphasized: false,
} as const;
const connection = {
  mark: "connection",
  tone: "muted",
  detail: "word",
  needsYou: false,
  emphasized: false,
} as const;

/**
 * Every state a thread can be in, for rows, headings, cards, the palette, notifications and the
 * window title. Most urgent first: a folded group shows the first of its members' states.
 */
export const THREAD_STATES = {
  approval: { label: msg({ context: "thread status" })`Needs approval`, ...needsYou },
  input: { label: msg({ context: "thread status" })`Needs an answer`, ...needsYou },
  plan: { label: msg({ context: "thread status" })`Plan ready`, ...needsYou },
  failed: {
    label: msg({ context: "thread status" })`Failed`,
    mark: "alert",
    tone: "error",
    detail: "word",
    needsYou: false,
    emphasized: true,
  },
  limited: {
    label: msg({ context: "thread status" })`Limit reached`,
    mark: "limit",
    tone: "muted",
    detail: "word",
    needsYou: false,
    emphasized: true,
  },
  unread: {
    label: msg({ context: "thread status" })`Done`,
    mark: "dot",
    tone: "unread",
    detail: "time",
    needsYou: false,
    emphasized: true,
  },
  woke: {
    label: msg({ context: "thread status: woke from snooze" })`Woke`,
    mark: "snooze",
    tone: "muted",
    detail: "word",
    needsYou: false,
    emphasized: true,
  },
  goal: { label: msg({ context: "thread status" })`Working on a goal`, ...busy },
  running: { label: msg({ context: "thread status" })`Working`, ...busy },
  preparing: { label: msg({ context: "thread status" })`Setting up`, ...busy, detail: "word" },
  waiting: {
    label: msg({ context: "thread status" })`Waiting`,
    ...busy,
    mark: "dot",
    detail: "word",
  },
  connecting: { label: msg({ context: "thread status" })`Connecting`, ...connection },
  reconnecting: { label: msg({ context: "thread status" })`Reconnecting`, ...connection },
  offline: { label: msg({ context: "thread status" })`Offline`, ...connection },
  snoozed: {
    label: msg({ context: "thread status" })`Snoozed`,
    mark: "snooze",
    tone: "muted",
    detail: "word",
    needsYou: false,
    emphasized: false,
  },
  read: {
    label: msg({ context: "thread status" })`Read`,
    mark: null,
    tone: "muted",
    detail: "time",
    needsYou: false,
    emphasized: false,
  },
} as const satisfies Record<string, ThreadStatePresentation>;

export type ThreadState = keyof typeof THREAD_STATES;

// A connection problem belongs to its machine, and a snoozed or read thread has no news.
const FOLDED_THREAD_STATES = (Object.keys(THREAD_STATES) as ReadonlyArray<ThreadState>).filter(
  (state) => ["dot", "pulse", "alert", "limit"].includes(THREAD_STATES[state].mark ?? ""),
);

export type ThreadStateInput = ThreadListRowStatusInput &
  Partial<
    Pick<
      EnvironmentThreadShell,
      "goal" | "hasActionableProposedPlan" | "interactionMode" | "settledOverride"
    >
  >;

/** A plan turn ended and left a plan nobody has acted on. */
function hasPlanToConfirm(thread: ThreadStateInput): boolean {
  if (thread.interactionMode !== "plan" || !thread.hasActionableProposedPlan) return false;
  const run = thread.latestRun;
  return (
    run !== null &&
    run.status !== "preparing" &&
    run.status !== "queued" &&
    run.status !== "starting" &&
    run.status !== "running" &&
    run.status !== "waiting" &&
    thread.runtime?.activeRunId !== run.runId
  );
}

export function resolveThreadState(
  thread: ThreadStateInput,
  options: { readonly woke?: boolean; readonly snoozed?: boolean } = {},
): ThreadState {
  const status = resolveThreadListRowStatus(thread);
  // Background work keeps the runtime idle, not running, and does not hold back the plan.
  const planReady =
    (status === "ready" || (status === "waiting" && thread.runtime?.status === "idle")) &&
    hasPlanToConfirm(thread);
  if (status === "working") return thread.goal?.status === "active" ? "goal" : "running";
  if (status !== "ready" && status !== "failed" && status !== "limited" && !planReady) {
    return status;
  }
  // Settling a thread closes whatever its last turn left open.
  if (thread.settledOverride === "settled") return "read";
  if (status === "failed" || status === "limited") return status;
  if (planReady) return "plan";
  if (options.snoozed) return "snoozed";
  if (options.woke) return "woke";
  return hasUnseenCompletion(thread) ? "unread" : "read";
}

/** The state a heading shows for the threads folded away under it, or null when none has news. */
export function mostUrgentThreadState(states: Iterable<ThreadState>): ThreadState | null {
  const present = new Set(states);
  return FOLDED_THREAD_STATES.find((state) => present.has(state)) ?? null;
}

/** Whether a row steps back visually: it is busy, or it is read and has nothing new. */
export function shouldRecedeThreadListRow(input: {
  readonly status: ThreadListStatus;
  readonly isUnread: boolean;
  readonly isWoke: boolean;
  readonly isActive: boolean;
  readonly isSelected: boolean;
}): boolean {
  if (input.isActive || input.isSelected || input.status === "input") {
    return false;
  }
  if (input.status === "preparing" || input.status === "working" || input.status === "waiting") {
    return true;
  }
  if (input.status === "ready" || input.status === "approval") {
    return !input.isUnread && !input.isWoke;
  }
  return false;
}
