import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import {
  IsoDateTime,
  ProjectId,
  ThreadId,
  TrimmedNonEmptyString,
  TrimmedString,
} from "../baseSchemas.ts";
import { ModelSelection } from "../modelSelection.ts";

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

export const DEFAULT_TASK_ACTOR_TEMPLATE = "{provider}-{model}/z3code#{thread}";

const emptyByDefault = TrimmedString.pipe(Schema.withDecodingDefault(Effect.succeed("")));

export const TaskSettings = Schema.Struct({
  /** Used for projects without their own `.beads`; empty turns tasks off for them. */
  directory: emptyByDefault,
  /** Placeholders: `{provider}`, `{model}`, `{thread}`. Empty uses the default. */
  actorTemplate: emptyByDefault,
  /** Narrows the waiting group, for example `wait:*`; empty shows every blocked task. */
  waitingLabelPattern: emptyByDefault,
});
export type TaskSettings = typeof TaskSettings.Type;

export const DEFAULT_TASK_SETTINGS: TaskSettings = Schema.decodeSync(TaskSettings)({});

/** Where a project's tasks come from: its own beads database, or the configured directory. */
export const TaskBoardSource = Schema.Literals(["project", "configured"]);
export type TaskBoardSource = typeof TaskBoardSource.Type;

/**
 * - `working`: claimed for the thread, which is running.
 * - `waiting`: z3code blocked the task on the thread's question; only z3code undoes this.
 * - `finished`: the thread finished while the task was still in progress and held; the user closes or releases it.
 * - `ended`: z3code released or closed it, or bd showed that someone else changed it. No more automatic writes.
 */
export const TaskAssignmentState = Schema.Literals(["working", "waiting", "finished", "ended"]);
export type TaskAssignmentState = typeof TaskAssignmentState.Type;

export const TaskAssignmentSummary = Schema.Struct({
  threadId: ThreadId,
  projectId: ProjectId,
  taskId: BeadsTaskId,
  taskTitle: Schema.String,
  state: TaskAssignmentState,
  provider: TrimmedNonEmptyString,
  model: TrimmedNonEmptyString,
  claimedAt: IsoDateTime,
});
export type TaskAssignmentSummary = typeof TaskAssignmentSummary.Type;

export const TasksBoardInput = Schema.Struct({
  projectId: ProjectId,
  /** Skips the server's cache; the panel's refresh button sets it. */
  refresh: Schema.optionalKey(Schema.Boolean),
});
export type TasksBoardInput = typeof TasksBoardInput.Type;

export const TasksBoardResult = Schema.Union([
  Schema.Struct({ enabled: Schema.Literal(false) }),
  Schema.Struct({
    enabled: Schema.Literal(true),
    source: TaskBoardSource,
    board: BeadsTaskBoard,
  }),
]);
export type TasksBoardResult = typeof TasksBoardResult.Type;

export const TasksAssignInput = Schema.Struct({
  projectId: ProjectId,
  taskId: BeadsTaskId,
  modelSelection: ModelSelection,
});
export type TasksAssignInput = typeof TasksAssignInput.Type;

export const TasksAssignResult = Schema.Struct({
  threadId: ThreadId,
  assignment: TaskAssignmentSummary,
});
export type TasksAssignResult = typeof TasksAssignResult.Type;

export const TasksThreadActionInput = Schema.Struct({
  threadId: ThreadId,
});
export type TasksThreadActionInput = typeof TasksThreadActionInput.Type;

export const TasksThreadActionResult = Schema.Struct({
  outcome: BeadsTaskWriteOutcome,
  assignment: TaskAssignmentSummary,
});
export type TasksThreadActionResult = typeof TasksThreadActionResult.Type;

export const TasksDeferStaleInput = Schema.Struct({
  projectId: ProjectId,
  taskIds: Schema.Array(BeadsTaskId),
});
export type TasksDeferStaleInput = typeof TasksDeferStaleInput.Type;

export const TasksAssignmentsSnapshot = Schema.Struct({
  /** Assignments that are not `ended`. */
  assignments: Schema.Array(TaskAssignmentSummary),
});
export type TasksAssignmentsSnapshot = typeof TasksAssignmentsSnapshot.Type;

export const TasksErrorReason = Schema.Literals([
  "off",
  "project-not-found",
  "task-not-ready",
  "claim-rejected",
  "no-assignment",
  "not-finished",
  "actor-empty",
  "command-failed",
  "launch-failed",
]);
export type TasksErrorReason = typeof TasksErrorReason.Type;

export class TasksError extends Schema.TaggedError<TasksError>()("TasksError", {
  reason: TasksErrorReason,
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}
