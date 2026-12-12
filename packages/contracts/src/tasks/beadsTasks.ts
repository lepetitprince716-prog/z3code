import * as Schema from "effect/Schema";

import { IsoDateTime, ThreadId, TrimmedNonEmptyString } from "../baseSchemas.ts";

// Ids are passed to `bd` as a positional argument, so one that starts with a dash would read as a flag.
export const BeadsTaskId = TrimmedNonEmptyString.check(
  Schema.isPattern(/^[A-Za-z0-9][A-Za-z0-9._-]*$/),
).pipe(Schema.brand("BeadsTaskId"));
export type BeadsTaskId = typeof BeadsTaskId.Type;

export const BeadsTask = Schema.Struct({
  id: BeadsTaskId,
  title: Schema.String,
  description: Schema.optionalKey(Schema.String),
  status: Schema.String,
  priority: Schema.optionalKey(Schema.Int),
  assignee: Schema.optionalKey(Schema.String),
  labels: Schema.Array(Schema.String),
  notes: Schema.optionalKey(Schema.String),
  updatedAt: IsoDateTime,
});
export type BeadsTask = typeof BeadsTask.Type;

export const BeadsTaskBoard = Schema.Struct({
  directory: Schema.String,
  /** Blocked tasks changed within the last week. */
  waiting: Schema.Array(BeadsTask),
  /** Blocked tasks unchanged for a week, shown as one collapsed line. */
  staleWaiting: Schema.Array(BeadsTask),
  ready: Schema.Array(BeadsTask),
  readAt: IsoDateTime,
});
export type BeadsTaskBoard = typeof BeadsTaskBoard.Type;

/** A task claimed by z3code for one thread; every later write is guarded on `actor`. */
export const BeadsTaskAssignment = Schema.Struct({
  taskId: BeadsTaskId,
  /** The task directory on the home workstation. */
  directory: Schema.String,
  actor: TrimmedNonEmptyString,
  threadId: ThreadId,
  provider: TrimmedNonEmptyString,
  model: TrimmedNonEmptyString,
  claimedAt: IsoDateTime,
  referenceWritten: Schema.Boolean,
});
export type BeadsTaskAssignment = typeof BeadsTaskAssignment.Type;

/** `skipped` means the task no longer matched the guard: someone else already handled it. */
export const BeadsTaskWriteOutcome = Schema.Literals(["applied", "skipped"]);
export type BeadsTaskWriteOutcome = typeof BeadsTaskWriteOutcome.Type;

export const BeadsTaskReleaseReason = Schema.Literals([
  "launch-failed",
  "thread-failed",
  "thread-interrupted",
  "user",
]);
export type BeadsTaskReleaseReason = typeof BeadsTaskReleaseReason.Type;

export const BeadsTaskDeferResult = Schema.Struct({
  deferred: Schema.Array(BeadsTaskId),
  skipped: Schema.Array(BeadsTaskId),
});
export type BeadsTaskDeferResult = typeof BeadsTaskDeferResult.Type;
