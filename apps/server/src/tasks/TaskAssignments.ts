import {
  BeadsTaskId,
  ProjectId,
  TaskAssignmentState,
  TaskBoardSource,
  ThreadId,
  type BeadsTaskAssignment,
  type TaskAssignmentSummary,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import * as SqlClient from "effect/sql/SqlClient";

export interface TaskAssignmentRecord extends BeadsTaskAssignment {
  readonly projectId: ProjectId;
  readonly taskTitle: string;
  readonly source: TaskBoardSource;
  readonly state: TaskAssignmentState;
}

export const toSummary = (record: TaskAssignmentRecord): TaskAssignmentSummary => ({
  threadId: record.threadId,
  projectId: record.projectId,
  taskId: record.taskId,
  taskTitle: record.taskTitle,
  state: record.state,
  provider: record.provider,
  model: record.model,
  claimedAt: record.claimedAt,
});

const Row = Schema.Struct({
  threadId: ThreadId,
  projectId: ProjectId,
  taskId: BeadsTaskId,
  taskTitle: Schema.String,
  directory: Schema.String,
  source: TaskBoardSource,
  actor: Schema.String,
  provider: Schema.String,
  model: Schema.String,
  claimedAt: Schema.String,
  referenceWritten: Schema.Number,
  state: TaskAssignmentState,
});
const decodeRow = Schema.decodeUnknownOption(Row);

/**
 * Tasks claimed for threads, mirrored in memory. The reactor reads it on every domain event, so a
 * lookup must not touch the database; writes go to both.
 */
export class TaskAssignments extends Context.Service<
  TaskAssignments,
  {
    readonly get: (threadId: ThreadId) => Effect.Effect<Option.Option<TaskAssignmentRecord>>;
    readonly put: (record: TaskAssignmentRecord) => Effect.Effect<void>;
    /** Every assignment that is not `ended`, now and after each change. */
    readonly changes: Stream.Stream<ReadonlyArray<TaskAssignmentRecord>>;
  }
>()("t3/tasks/TaskAssignments") {}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const rows = yield* sql`
    SELECT
      thread_id AS "threadId",
      project_id AS "projectId",
      task_id AS "taskId",
      task_title AS "taskTitle",
      directory,
      source,
      actor,
      provider,
      model,
      claimed_at AS "claimedAt",
      reference_written AS "referenceWritten",
      state
    FROM task_assignments
  `.pipe(
    Effect.catchCause((cause) =>
      Effect.logWarning("reading task assignments failed", { cause }).pipe(Effect.as([])),
    ),
  );
  const loaded = rows.flatMap((raw) =>
    Option.match(decodeRow(raw), {
      onNone: () => [],
      onSome: ({ referenceWritten, ...row }): ReadonlyArray<TaskAssignmentRecord> => [
        { ...row, referenceWritten: referenceWritten !== 0 },
      ],
    }),
  );
  const records = yield* SubscriptionRef.make<ReadonlyMap<ThreadId, TaskAssignmentRecord>>(
    new Map(loaded.map((record) => [record.threadId, record])),
  );

  const put: TaskAssignments["Service"]["put"] = Effect.fn("TaskAssignments.put")(
    function* (record) {
      yield* SubscriptionRef.update(records, (current) =>
        new Map(current).set(record.threadId, record),
      );
      const updatedAt = DateTime.formatIso(yield* DateTime.now);
      yield* sql`
        INSERT INTO task_assignments (
          thread_id, project_id, task_id, task_title, directory, source, actor, provider, model,
          claimed_at, reference_written, state, updated_at
        )
        VALUES (
          ${record.threadId}, ${record.projectId}, ${record.taskId}, ${record.taskTitle},
          ${record.directory}, ${record.source}, ${record.actor}, ${record.provider},
          ${record.model}, ${record.claimedAt}, ${record.referenceWritten ? 1 : 0},
          ${record.state}, ${updatedAt}
        )
        ON CONFLICT (thread_id) DO UPDATE SET
          reference_written = excluded.reference_written,
          state = excluded.state,
          updated_at = excluded.updated_at
      `.pipe(Effect.ignore({ log: true }));
    },
  );

  // Untraced: the reactor looks up every domain event here, almost always to find nothing.
  const get: TaskAssignments["Service"]["get"] = Effect.fnUntraced(function* (threadId) {
    return Option.fromNullishOr((yield* SubscriptionRef.get(records)).get(threadId));
  });

  return TaskAssignments.of({
    get,
    put,
    changes: SubscriptionRef.changes(records).pipe(
      Stream.map((current) => [...current.values()].filter((record) => record.state !== "ended")),
    ),
  });
});

export const layer = Layer.effect(TaskAssignments, make);
