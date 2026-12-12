import {
  BeadsTaskId,
  DEFAULT_TASK_ACTOR_TEMPLATE,
  type BeadsTask,
  type BeadsTaskAssignment,
  type BeadsTaskBoard,
  type BeadsTaskDeferResult,
  type BeadsTaskReleaseReason,
  type BeadsTaskWriteOutcome,
  type TaskBoardSource,
  type ThreadId,
} from "@t3tools/contracts";
import { expandHomePath } from "@t3tools/provider-core/server/pathExpansion";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Cache from "effect/Cache";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import * as ProcessRunner from "../processRunner.ts";

const BD_GUARD_MISMATCH_EXIT_CODE = 13;
const BOARD_TIME_TO_LIVE = Duration.seconds(30);
const STALE_AFTER = Duration.days(7);
const BOARD_CACHE_CAPACITY = 32;

/** Actor named on reads and on writes that no claim owns, such as deferring stale tasks. */
const READER_ACTOR = "z3code";

export class BeadsCommandError extends Schema.TaggedError<BeadsCommandError>()(
  "BeadsCommandError",
  {
    operation: Schema.String,
    directory: Schema.String,
    exitCode: Schema.optional(Schema.NullOr(Schema.Number)),
    cause: Schema.optional(Schema.Defect()),
  },
) {
  override get message(): string {
    return this.exitCode === undefined
      ? `bd ${this.operation} failed in '${this.directory}'.`
      : `bd ${this.operation} exited with code ${this.exitCode} in '${this.directory}'.`;
  }
}

export class BeadsTaskClaimRejectedError extends Schema.TaggedError<BeadsTaskClaimRejectedError>()(
  "BeadsTaskClaimRejectedError",
  {
    directory: Schema.String,
    taskId: BeadsTaskId,
  },
) {
  override get message(): string {
    return `Task ${this.taskId} is no longer open and unassigned.`;
  }
}

export class BeadsTaskActorEmptyError extends Schema.TaggedError<BeadsTaskActorEmptyError>()(
  "BeadsTaskActorEmptyError",
  {},
) {
  override get message(): string {
    return "The task actor template renders an empty name.";
  }
}

const BdIssue = Schema.Struct({
  id: BeadsTaskId,
  title: Schema.String,
  description: Schema.optionalKey(Schema.String),
  status: Schema.String,
  priority: Schema.optionalKey(Schema.Int),
  assignee: Schema.optionalKey(Schema.String),
  labels: Schema.optionalKey(Schema.NullOr(Schema.Array(Schema.String))),
  notes: Schema.optionalKey(Schema.String),
  updated_at: Schema.String,
});
// Go encodes an empty slice as `null`, both for the result and for `labels`.
const decodeIssues = Schema.decodeEffect(
  Schema.fromJsonString(Schema.NullOr(Schema.Array(BdIssue))),
);
// `show` prints one issue, or a list of the ids it was given.
const decodeShown = Schema.decodeEffect(
  Schema.fromJsonString(Schema.Union([Schema.NullOr(Schema.Array(BdIssue)), BdIssue])),
);

const toTask = ({ updated_at, labels, ...issue }: typeof BdIssue.Type): BeadsTask => ({
  ...issue,
  labels: labels ?? [],
  updatedAt: updated_at,
});

export const firstLine = (text: string): string => text.trim().split(/\r?\n/, 1)[0] ?? "";

export const renderActor = (
  template: string,
  input: { readonly provider: string; readonly model: string; readonly threadId: ThreadId },
): string => {
  const thread = input.threadId.replace(/[^A-Za-z0-9]/g, "").slice(-6);
  return (template.trim() === "" ? DEFAULT_TASK_ACTOR_TEMPLATE : template)
    .replaceAll("{provider}", input.provider)
    .replaceAll("{model}", input.model)
    .replaceAll("{thread}", thread)
    .trim()
    .replace(/\s+/g, "-");
};

const taskFirstMessage = (task: BeadsTask): string =>
  task.description === undefined || task.description.trim() === ""
    ? `${task.id}: ${task.title}`
    : `${task.id}: ${task.title}\n\n${task.description}`;

const releaseNote = (reason: BeadsTaskReleaseReason, threadId: ThreadId): string => {
  switch (reason) {
    case "launch-failed":
      return `z3code could not start thread ${threadId}; claim released`;
    case "thread-failed":
      return `z3code thread ${threadId} failed; claim released`;
    case "thread-interrupted":
      return `z3code thread ${threadId} was interrupted; claim released`;
    case "user":
      return `Released from z3code thread ${threadId}`;
  }
};

export interface BeadsTaskClaim {
  readonly assignment: BeadsTaskAssignment;
  readonly task: BeadsTask;
  readonly firstMessage: string;
}

export interface BeadsTaskAssignInput {
  readonly directory: string;
  readonly task: BeadsTask;
  readonly provider: string;
  readonly model: string;
  /** Allocated by the caller so the actor name and the written reference can name it before launch. */
  readonly threadId: ThreadId;
  /** Empty uses the default template. */
  readonly actorTemplate: string;
}

/** The status a release starts from: z3code blocks a task on a question, so it also releases a blocked one. */
export type BeadsTaskReleaseFrom = "in_progress" | "blocked";

export class BeadsTasks extends Context.Service<
  BeadsTasks,
  {
    /** The open project's own beads database wins over the configured task directory. */
    readonly resolveDirectory: (input: {
      readonly configuredDirectory: string;
      readonly projectRoot?: string | undefined;
    }) => Effect.Effect<
      Option.Option<{ readonly directory: string; readonly source: TaskBoardSource }>
    >;
    readonly board: (input: {
      readonly directory: string;
      /** Empty or absent shows every blocked task. */
      readonly waitingLabelPattern?: string | undefined;
      readonly refresh?: boolean | undefined;
    }) => Effect.Effect<BeadsTaskBoard, BeadsCommandError>;
    /** The task as bd has it now, or none when bd does not know it. */
    readonly show: (input: {
      readonly directory: string;
      readonly taskId: BeadsTaskId;
    }) => Effect.Effect<Option.Option<BeadsTask>, BeadsCommandError>;
    /** Claims the task, then calls `launch`; a failed or interrupted launch releases the claim. */
    readonly assign: <E, R>(
      input: BeadsTaskAssignInput,
      launch: (claim: BeadsTaskClaim) => Effect.Effect<void, E, R>,
    ) => Effect.Effect<
      BeadsTaskAssignment,
      BeadsCommandError | BeadsTaskClaimRejectedError | BeadsTaskActorEmptyError | E,
      R
    >;
    readonly blockOnQuestion: (
      assignment: BeadsTaskAssignment,
      question: string,
    ) => Effect.Effect<BeadsTaskWriteOutcome, BeadsCommandError>;
    readonly resumeAfterAnswer: (
      assignment: BeadsTaskAssignment,
    ) => Effect.Effect<BeadsTaskWriteOutcome, BeadsCommandError>;
    readonly release: (
      assignment: BeadsTaskAssignment,
      reason: BeadsTaskReleaseReason,
      from: BeadsTaskReleaseFrom,
    ) => Effect.Effect<BeadsTaskWriteOutcome, BeadsCommandError>;
    readonly close: (
      assignment: BeadsTaskAssignment,
    ) => Effect.Effect<BeadsTaskWriteOutcome, BeadsCommandError>;
    /** Notes on the home workstation, for example when a handoff card leaves or its result returns. */
    readonly appendNote: (input: {
      readonly directory: string;
      readonly taskId: BeadsTaskId;
      readonly actor: string;
      readonly text: string;
    }) => Effect.Effect<BeadsTaskWriteOutcome, BeadsCommandError>;
    /** Defers the named tasks that are still stale, waiting and unassigned; the user's explicit action. */
    readonly deferStale: (input: {
      readonly directory: string;
      readonly waitingLabelPattern?: string | undefined;
      readonly taskIds: ReadonlyArray<BeadsTaskId>;
    }) => Effect.Effect<BeadsTaskDeferResult, BeadsCommandError>;
  }
>()("t3/tasks/BeadsTasks") {}

interface GuardedUpdate {
  readonly operation: string;
  readonly directory: string;
  readonly actor: string;
  readonly taskId: BeadsTaskId;
  readonly ifStatus?: string;
  readonly ifAssignee: string;
  readonly note?: string;
  readonly status?: string;
  readonly assignee?: string;
}

// Neither a path nor a bd argument can hold NUL, so it separates the two parts of a cache key.
const boardKey = (directory: string, waitingLabelPattern: string) =>
  `${directory}\u0000${waitingLabelPattern}`;

const make = Effect.gen(function* () {
  const processRunner = yield* ProcessRunner.ProcessRunner;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  const runBd = Effect.fn("BeadsTasks.runBd")(function* (input: {
    readonly operation: string;
    readonly directory: string;
    readonly actor: string;
    readonly args: ReadonlyArray<string>;
  }) {
    yield* Effect.annotateCurrentSpan("beads.operation", input.operation);
    return yield* processRunner
      .run({
        command: "bd",
        // `--sandbox` keeps bd from auto-pushing to a Dolt remote, which would be z3code's own egress.
        args: ["--actor", input.actor, "-C", input.directory, "--json", "--sandbox", ...input.args],
      })
      .pipe(
        Effect.mapError(
          (cause) =>
            new BeadsCommandError({
              operation: input.operation,
              directory: input.directory,
              cause,
            }),
        ),
      );
  });

  const readIssues = Effect.fn("BeadsTasks.readIssues")(function* (
    operation: string,
    directory: string,
    args: ReadonlyArray<string>,
  ) {
    const result = yield* runBd({ operation, directory, actor: READER_ACTOR, args });
    if (result.code !== 0) {
      return yield* new BeadsCommandError({ operation, directory, exitCode: result.code });
    }
    const issues = yield* decodeIssues(result.stdout).pipe(
      Effect.mapError((cause) => new BeadsCommandError({ operation, directory, cause })),
    );
    return (issues ?? []).map(toTask);
  });

  const readBoard = Effect.fn("BeadsTasks.readBoard")(function* (key: string) {
    const [directory = "", waitingLabelPattern = ""] = key.split("\u0000");
    const waiting = yield* readIssues("list", directory, [
      "list",
      "--status",
      "blocked",
      "--limit",
      "0",
      ...(waitingLabelPattern === "" ? [] : ["--label-pattern", waitingLabelPattern]),
    ]);
    const ready = yield* readIssues("ready", directory, ["ready"]);
    return { waiting, ready, readAtMillis: yield* Clock.currentTimeMillis };
  });

  const boards = yield* Cache.makeWith(readBoard, {
    capacity: BOARD_CACHE_CAPACITY,
    timeToLive: (exit) => (Exit.isSuccess(exit) ? BOARD_TIME_TO_LIVE : Duration.zero),
  });

  const board: BeadsTasks["Service"]["board"] = Effect.fn("BeadsTasks.board")(function* (input) {
    const key = boardKey(input.directory, input.waitingLabelPattern?.trim() ?? "");
    if (input.refresh === true) yield* Cache.invalidate(boards, key);
    const read = yield* Cache.get(boards, key);
    const staleBefore = (yield* Clock.currentTimeMillis) - Duration.toMillis(STALE_AFTER);
    const isStale = (task: BeadsTask) => Date.parse(task.updatedAt) < staleBefore;
    return {
      directory: input.directory,
      waiting: read.waiting.filter((task) => !isStale(task)),
      staleWaiting: read.waiting.filter(isStale),
      ready: read.ready,
      readAt: DateTime.formatIso(DateTime.makeUnsafe(read.readAtMillis)),
    };
  });

  const show: BeadsTasks["Service"]["show"] = Effect.fn("BeadsTasks.show")(function* (input) {
    const result = yield* runBd({
      operation: "show",
      directory: input.directory,
      actor: READER_ACTOR,
      args: ["show", input.taskId],
    });
    if (result.code !== 0) {
      return yield* new BeadsCommandError({
        operation: "show",
        directory: input.directory,
        exitCode: result.code,
      });
    }
    const shown = yield* decodeShown(result.stdout).pipe(
      Effect.mapError(
        (cause) => new BeadsCommandError({ operation: "show", directory: input.directory, cause }),
      ),
    );
    const issues = shown === null ? [] : Array.isArray(shown) ? shown : [shown];
    return Option.fromNullishOr(issues.find((issue) => issue.id === input.taskId)).pipe(
      Option.map(toTask),
    );
  });

  const update = Effect.fn("BeadsTasks.update")(function* (input: GuardedUpdate) {
    const result = yield* runBd({
      operation: input.operation,
      directory: input.directory,
      actor: input.actor,
      args: [
        "update",
        input.taskId,
        ...(input.ifStatus === undefined ? [] : ["--if-status", input.ifStatus]),
        "--if-assignee",
        input.ifAssignee,
        // The `=` form keeps note text that starts with a dash from being read as a flag.
        ...(input.note === undefined ? [] : [`--append-notes=${input.note}`]),
        ...(input.status === undefined ? [] : ["--status", input.status]),
        ...(input.assignee === undefined ? [] : ["--assignee", input.assignee]),
      ],
    }).pipe(Effect.ensuring(Cache.invalidateAll(boards)));
    if (result.code === 0) return "applied" as const;
    if (result.code === BD_GUARD_MISMATCH_EXIT_CODE) return "skipped" as const;
    return yield* new BeadsCommandError({
      operation: input.operation,
      directory: input.directory,
      exitCode: result.code,
    });
  });

  // bd refuses a guard with no field update to ride on, so a note alone re-sets the held assignee.
  const appendNote: BeadsTasks["Service"]["appendNote"] = (input) =>
    update({
      operation: "note",
      directory: input.directory,
      actor: input.actor,
      taskId: input.taskId,
      ifAssignee: input.actor,
      note: input.text,
      assignee: input.actor,
    });

  const release: BeadsTasks["Service"]["release"] = (assignment, reason, from) =>
    update({
      operation: "release",
      directory: assignment.directory,
      actor: assignment.actor,
      taskId: assignment.taskId,
      ifStatus: from,
      ifAssignee: assignment.actor,
      note: releaseNote(reason, assignment.threadId),
      status: "open",
      assignee: "",
    });

  const assign: BeadsTasks["Service"]["assign"] = (input, launch) =>
    Effect.uninterruptibleMask((restore) =>
      Effect.gen(function* () {
        const actor = renderActor(input.actorTemplate, input);
        // An empty `--if-assignee` means unassigned, so an empty actor would match every free task.
        if (actor === "") return yield* new BeadsTaskActorEmptyError();
        // bd refuses `--claim` together with guards; this guarded claim is just as atomic and exits 13 on a lost race.
        const claimed = yield* update({
          operation: "claim",
          directory: input.directory,
          actor,
          taskId: input.task.id,
          ifStatus: "open",
          ifAssignee: "",
          status: "in_progress",
          assignee: actor,
        });
        if (claimed === "skipped") {
          return yield* new BeadsTaskClaimRejectedError({
            directory: input.directory,
            taskId: input.task.id,
          });
        }
        const assignment = {
          taskId: input.task.id,
          directory: input.directory,
          actor,
          threadId: input.threadId,
          provider: input.provider,
          model: input.model,
          claimedAt: DateTime.formatIso(yield* DateTime.now),
          referenceWritten: false,
        } satisfies BeadsTaskAssignment;
        yield* restore(
          launch({ assignment, task: input.task, firstMessage: taskFirstMessage(input.task) }),
        ).pipe(
          Effect.onError(() =>
            release(assignment, "launch-failed", "in_progress").pipe(
              Effect.ignore({ log: "Warn", message: "Failed to release a task claim" }),
            ),
          ),
        );
        // The thread is running now, so a failed reference write keeps the claim.
        const written = yield* appendNote({
          directory: input.directory,
          taskId: input.task.id,
          actor,
          text: `z3code thread ${input.threadId} (${input.provider} ${input.model})`,
        }).pipe(
          Effect.catchTags({
            BeadsCommandError: (error) =>
              Effect.logWarning("Failed to write the thread reference to a task", error).pipe(
                Effect.as("skipped" as const),
              ),
          }),
        );
        return { ...assignment, referenceWritten: written === "applied" };
      }),
    );

  const blockOnQuestion: BeadsTasks["Service"]["blockOnQuestion"] = (assignment, question) =>
    update({
      operation: "block",
      directory: assignment.directory,
      actor: assignment.actor,
      taskId: assignment.taskId,
      ifStatus: "in_progress",
      ifAssignee: assignment.actor,
      note: firstLine(question),
      status: "blocked",
    });

  const resumeAfterAnswer: BeadsTasks["Service"]["resumeAfterAnswer"] = (assignment) =>
    update({
      operation: "resume",
      directory: assignment.directory,
      actor: assignment.actor,
      taskId: assignment.taskId,
      ifStatus: "blocked",
      ifAssignee: assignment.actor,
      status: "in_progress",
    });

  const close: BeadsTasks["Service"]["close"] = (assignment) =>
    update({
      operation: "close",
      directory: assignment.directory,
      actor: assignment.actor,
      taskId: assignment.taskId,
      ifStatus: "in_progress",
      ifAssignee: assignment.actor,
      note: `Closed from z3code thread ${assignment.threadId}`,
      status: "closed",
    });

  const deferStale: BeadsTasks["Service"]["deferStale"] = Effect.fn("BeadsTasks.deferStale")(
    function* (input) {
      const current = yield* board({
        directory: input.directory,
        waitingLabelPattern: input.waitingLabelPattern,
        refresh: true,
      });
      const requested = new Set<string>(input.taskIds);
      const candidates = current.staleWaiting.filter(
        (task) => requested.has(task.id) && (task.assignee ?? "") === "",
      );
      const deferred: BeadsTaskId[] = [];
      for (const task of candidates) {
        const outcome = yield* update({
          operation: "defer",
          directory: input.directory,
          actor: READER_ACTOR,
          taskId: task.id,
          ifStatus: "blocked",
          ifAssignee: "",
          status: "deferred",
        });
        if (outcome === "applied") deferred.push(task.id);
      }
      const deferredIds = new Set<string>(deferred);
      return {
        deferred,
        skipped: input.taskIds.filter((taskId) => !deferredIds.has(taskId)),
      };
    },
  );

  const resolveDirectory: BeadsTasks["Service"]["resolveDirectory"] = Effect.fn(
    "BeadsTasks.resolveDirectory",
  )(function* (input) {
    if (input.projectRoot !== undefined) {
      const hasOwnDatabase = yield* fileSystem
        .exists(path.join(input.projectRoot, ".beads"))
        .pipe(Effect.catchTags({ PlatformError: () => Effect.succeed(false) }));
      if (hasOwnDatabase) {
        return Option.some({ directory: input.projectRoot, source: "project" as const });
      }
    }
    if (input.configuredDirectory === "") return Option.none();
    const configured = expandHomePath(input.configuredDirectory, yield* HostProcess.HomeDirectory);
    return path.isAbsolute(configured)
      ? Option.some({ directory: path.resolve(configured), source: "configured" as const })
      : Option.none();
  });

  return BeadsTasks.of({
    resolveDirectory,
    board,
    show,
    assign,
    blockOnQuestion,
    resumeAfterAnswer,
    release,
    close,
    appendNote,
    deferStale,
  });
});

export const layer = Layer.effect(BeadsTasks, make);
