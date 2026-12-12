import {
  CommandId,
  DEFAULT_PROVIDER_INTERACTION_MODE,
  ThreadId,
  TasksError,
  type BeadsTaskDeferResult,
  type OrchestrationV2DomainEvent,
  type Project,
  type ProjectId,
  type RunId,
  type RuntimeRequestId,
  type TasksAssignInput,
  type TasksAssignResult,
  type TasksAssignmentsSnapshot,
  type TasksBoardInput,
  type TasksBoardResult,
  type TasksDeferStaleInput,
  type TasksThreadActionResult,
} from "@t3tools/contracts";
import { randomUuidV4 } from "@t3tools/provider-core/server/randomUuid";
import * as KeyedLock from "@t3tools/shared/KeyedLock";
import {
  resolveProjectFileBackedSetting,
  resolveProjectSettings,
} from "@t3tools/shared/projectSettings";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FiberSet from "effect/FiberSet";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import type * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";

import { forkParked } from "../serverActivation.ts";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import * as ThreadLaunch from "../orchestration-v2/ThreadLaunchService.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as T3ProjectFileLoader from "../project/T3ProjectFileLoader.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as BeadsTasks from "./BeadsTasks.ts";
import * as TaskAssignments from "./TaskAssignments.ts";

const ACTIVE_RUN_STATUSES = new Set(["preparing", "queued", "starting", "running", "waiting"]);

const QUESTION_FALLBACK = "Waiting for an answer in z3code";

export class Tasks extends Context.Service<
  Tasks,
  {
    /** Runs no bd command when the project has no beads database and no task directory is set. */
    readonly board: (input: TasksBoardInput) => Effect.Effect<TasksBoardResult, TasksError>;
    /** Claims the task, then starts a thread with it as the first message. */
    readonly assign: (input: TasksAssignInput) => Effect.Effect<TasksAssignResult, TasksError>;
    readonly close: (threadId: ThreadId) => Effect.Effect<TasksThreadActionResult, TasksError>;
    readonly release: (threadId: ThreadId) => Effect.Effect<TasksThreadActionResult, TasksError>;
    readonly deferStale: (
      input: TasksDeferStaleInput,
    ) => Effect.Effect<BeadsTaskDeferResult, TasksError>;
    readonly assignments: Stream.Stream<TasksAssignmentsSnapshot>;
    /** The claim a thread was assigned, for notes on the task's home workstation; its writes stay guarded on the actor. */
    readonly findAssignment: (
      threadId: ThreadId,
    ) => Effect.Effect<Option.Option<TaskAssignments.TaskAssignmentRecord>>;
    /** Follows the assigned thread: a question blocks the task, a failure or stop releases it. */
    readonly handle: (event: OrchestrationV2DomainEvent) => Effect.Effect<void>;
    readonly start: <E>(
      events: Stream.Stream<OrchestrationV2DomainEvent, E>,
    ) => Effect.Effect<void, never, Scope.Scope>;
  }
>()("t3/tasks/Tasks") {}

const commandFailed = (error: BeadsTasks.BeadsCommandError) =>
  new TasksError({ reason: "command-failed", message: error.message, cause: error });

const make = Effect.gen(function* () {
  const beads = yield* BeadsTasks.BeadsTasks;
  const store = yield* TaskAssignments.TaskAssignments;
  const serverSettings = yield* ServerSettings.ServerSettingsService;
  const projects = yield* ProjectService.ProjectService;
  const projectFiles = yield* T3ProjectFileLoader.T3ProjectFileLoader;
  const threadLaunch = yield* ThreadLaunch.ThreadLaunchService;
  const projections = yield* ProjectionStore.ProjectionStoreV2;
  // One lock per thread for the reactor, the user's clicks and the launch, so no two writes race.
  const threadLock = yield* KeyedLock.make<ThreadId>();

  const settings = serverSettings.getSettings.pipe(Effect.orDie);

  const requireProject = Effect.fn("Tasks.requireProject")(function* (projectId: ProjectId) {
    const project = yield* projects.getById(projectId).pipe(Effect.orDie);
    if (Option.isNone(project)) {
      return yield* new TasksError({
        reason: "project-not-found",
        message: `Project ${projectId} was not found.`,
      });
    }
    return project.value;
  });

  const resolveBoard = Effect.fn("Tasks.resolveBoard")(function* (project: Project) {
    const { tasks } = yield* settings;
    const resolved = yield* beads.resolveDirectory({
      configuredDirectory: tasks.directory,
      projectRoot: project.workspaceRoot,
    });
    return Option.map(resolved, (entry) => ({ ...entry, settings: tasks }));
  });

  const board: Tasks["Service"]["board"] = Effect.fn("Tasks.board")(function* (input) {
    const resolved = yield* resolveBoard(yield* requireProject(input.projectId));
    if (Option.isNone(resolved)) return { enabled: false as const };
    const { directory, source, settings: tasks } = resolved.value;
    const read = yield* beads
      .board({
        directory,
        waitingLabelPattern: tasks.waitingLabelPattern,
        refresh: input.refresh,
      })
      .pipe(Effect.mapError(commandFailed));
    return { enabled: true as const, source, board: read };
  });

  const setState = (record: TaskAssignments.TaskAssignmentRecord, state: typeof record.state) =>
    record.state === state ? Effect.void : store.put({ ...record, state });

  const assign: Tasks["Service"]["assign"] = Effect.fn("Tasks.assign")(function* (input) {
    const project = yield* requireProject(input.projectId);
    const resolved = yield* resolveBoard(project);
    if (Option.isNone(resolved)) {
      return yield* new TasksError({ reason: "off", message: "This project has no tasks." });
    }
    const { directory, source, settings: tasks } = resolved.value;
    const current = yield* beads
      .board({ directory, waitingLabelPattern: tasks.waitingLabelPattern })
      .pipe(Effect.mapError(commandFailed));
    const task = current.ready.find((candidate) => candidate.id === input.taskId);
    if (task === undefined) {
      return yield* new TasksError({
        reason: "task-not-ready",
        message: `Task ${input.taskId} is not ready to assign.`,
      });
    }
    const threadId = ThreadId.make(yield* randomUuidV4);
    const projectSettings = resolveProjectSettings(yield* settings, project.id, project).settings;
    const useWorktree =
      !projectSettings.thinMode &&
      (projectSettings.defaultThreadEnvMode ??
        resolveProjectFileBackedSetting(
          "defaultThreadEnvMode",
          null,
          Option.getOrNull(yield* projectFiles.load(project.workspaceRoot)),
        ).value) === "worktree";
    const workspaceStrategy = yield* threadLaunch.resolveClientWorkspaceStrategy({
      projectId: project.id,
      workspaceStrategy: useWorktree ? { type: "worktree", baseRef: "HEAD" } : { type: "root" },
    });

    const assignment = yield* threadLock.withLock(
      threadId,
      beads
        .assign(
          {
            directory,
            task,
            provider: input.modelSelection.instanceId,
            model: input.modelSelection.model,
            threadId,
            actorTemplate: tasks.actorTemplate,
          },
          // Stored before the thread exists, so the thread's first events find their claim.
          (claim) =>
            store
              .put({
                ...claim.assignment,
                projectId: project.id,
                taskTitle: task.title,
                source,
                state: "working",
              })
              .pipe(
                Effect.andThen(
                  threadLaunch.launch({
                    commandId: CommandId.make(`server:task-assign:${threadId}`),
                    threadId,
                    projectId: project.id,
                    title: task.title.trim() === "" ? task.id : task.title,
                    titleRenamed: true,
                    modelSelection: input.modelSelection,
                    runtimeMode: projectSettings.defaultRuntimeMode,
                    interactionMode: DEFAULT_PROVIDER_INTERACTION_MODE,
                    workspaceStrategy,
                    initialMessage: { text: claim.firstMessage, attachments: [] },
                    createdBy: "user",
                    creationSource: "server",
                  }),
                ),
              ),
        )
        .pipe(
          // Defects and interruption too: BeadsTasks has already released the claim by then.
          Effect.onError(() =>
            store.get(threadId).pipe(
              Effect.flatMap(
                Option.match({
                  onNone: () => Effect.void,
                  onSome: (record) => setState(record, "ended"),
                }),
              ),
            ),
          ),
          Effect.tap((claimed) =>
            store.get(threadId).pipe(
              Effect.flatMap(
                Option.match({
                  onNone: () => Effect.void,
                  onSome: (record) =>
                    store.put({ ...record, referenceWritten: claimed.referenceWritten }),
                }),
              ),
            ),
          ),
          Effect.catchTags({
            BeadsCommandError: (error) => Effect.fail(commandFailed(error)),
            BeadsTaskClaimRejectedError: (error) =>
              Effect.fail(
                new TasksError({ reason: "claim-rejected", message: error.message, cause: error }),
              ),
            BeadsTaskActorEmptyError: (error) =>
              Effect.fail(
                new TasksError({ reason: "actor-empty", message: error.message, cause: error }),
              ),
            ThreadLaunchError: (error) =>
              Effect.fail(
                new TasksError({ reason: "launch-failed", message: error.message, cause: error }),
              ),
            ThreadManagementProviderInstanceDisabledError: (error) =>
              Effect.fail(
                new TasksError({ reason: "launch-failed", message: error.message, cause: error }),
              ),
          }),
        ),
    );
    const record = yield* store.get(threadId);
    return {
      threadId,
      assignment: TaskAssignments.toSummary(
        Option.getOrElse(record, () => ({
          ...assignment,
          projectId: project.id,
          taskTitle: task.title,
          source,
          state: "working" as const,
        })),
      ),
    };
  });

  const requireFinished = Effect.fn("Tasks.requireFinished")(function* (threadId: ThreadId) {
    const record = yield* store.get(threadId);
    if (Option.isNone(record)) {
      return yield* new TasksError({
        reason: "no-assignment",
        message: `Thread ${threadId} has no assigned task.`,
      });
    }
    if (record.value.state !== "finished") {
      return yield* new TasksError({
        reason: "not-finished",
        message: `The task of thread ${threadId} is not waiting to be closed or released.`,
      });
    }
    return record.value;
  });

  // Close and Release are the user's clicks on a finished thread; either way z3code stops following the task.
  const finishByUser = (
    threadId: ThreadId,
    write: (
      record: TaskAssignments.TaskAssignmentRecord,
    ) => Effect.Effect<"applied" | "skipped", BeadsTasks.BeadsCommandError>,
  ) =>
    threadLock.withLock(
      threadId,
      Effect.gen(function* () {
        const record = yield* requireFinished(threadId);
        const outcome = yield* write(record).pipe(Effect.mapError(commandFailed));
        const ended = { ...record, state: "ended" as const };
        yield* store.put(ended);
        return { outcome, assignment: TaskAssignments.toSummary(ended) };
      }),
    );

  const close: Tasks["Service"]["close"] = Effect.fn("Tasks.close")((threadId) =>
    finishByUser(threadId, (record) => beads.close(record)),
  );

  const release: Tasks["Service"]["release"] = Effect.fn("Tasks.release")((threadId) =>
    finishByUser(threadId, (record) => beads.release(record, "user", "in_progress")),
  );

  const deferStale: Tasks["Service"]["deferStale"] = Effect.fn("Tasks.deferStale")(
    function* (input) {
      const resolved = yield* resolveBoard(yield* requireProject(input.projectId));
      if (Option.isNone(resolved)) {
        return yield* new TasksError({ reason: "off", message: "This project has no tasks." });
      }
      return yield* beads
        .deferStale({
          directory: resolved.value.directory,
          waitingLabelPattern: resolved.value.settings.waitingLabelPattern,
          taskIds: input.taskIds,
        })
        .pipe(Effect.mapError(commandFailed));
    },
  );

  const questionOf = Effect.fn("Tasks.questionOf")(function* (
    threadId: ThreadId,
    requestId: RuntimeRequestId,
  ) {
    const { turnItems } = yield* projections.getThreadRecords(threadId, ["turnItems"], {
      turnItemTypes: ["user_input_request"],
      turnItemRequestIds: [requestId],
    });
    for (const item of turnItems) {
      if (item.type !== "user_input_request") continue;
      const [first] = item.questions;
      if (first !== undefined) return first.question;
    }
    return QUESTION_FALLBACK;
  });

  const stoppedOnRequest = (threadId: ThreadId, runId: RunId) =>
    projections
      .getThreadRecords(threadId, ["turnItems"], {
        turnItemTypes: ["run_interrupt_request"],
        turnItemRunIds: [runId],
      })
      .pipe(Effect.map(({ turnItems }) => turnItems.length > 0));

  const hasOtherActiveRun = (threadId: ThreadId, runId: RunId) =>
    projections
      .getThreadRecords(threadId, ["runs"])
      .pipe(
        Effect.map(({ runs }) =>
          runs.some((run) => run.id !== runId && ACTIVE_RUN_STATUSES.has(run.status)),
        ),
      );

  const releaseFollowed = (
    record: TaskAssignments.TaskAssignmentRecord,
    reason: "thread-failed" | "thread-interrupted",
  ) =>
    // A task z3code blocked is released from blocked; never resume it first, or the agent could take it back in between.
    beads
      .release(record, reason, record.state === "waiting" ? "blocked" : "in_progress")
      .pipe(Effect.andThen(setState(record, "ended")));

  const react = Effect.fn("Tasks.react")(function* (event: OrchestrationV2DomainEvent) {
    const found = yield* store.get(event.threadId);
    if (Option.isNone(found)) return;
    const record = found.value;
    if (record.state === "ended") return;

    if (event.type === "turn-item.updated" && event.payload.type === "workstation_handoff") {
      const { card, direction, targetThreadId, updates } = event.payload.handoff;
      if (
        direction !== "outgoing" ||
        !targetThreadId ||
        card.task?.id !== record.taskId ||
        card.task.home !== card.from.environmentId
      )
        return;
      const last = updates.at(-1);
      if (last && last.status !== "returned") return;
      const target = `${card.to.environmentId}, thread ${targetThreadId}`;
      yield* beads.appendNote({
        directory: record.directory,
        taskId: record.taskId,
        actor: record.actor,
        text: last
          ? `Returned from ${target}: ${BeadsTasks.firstLine(last.note)}`
          : `Sent to ${target}`,
      });
      return;
    }

    if (event.type === "runtime-request.updated") {
      if (event.payload.kind !== "user_input") return;
      if (event.payload.status === "pending" && record.state === "working") {
        const question = yield* questionOf(event.threadId, event.payload.id);
        const outcome = yield* beads.blockOnQuestion(record, question);
        // Skipped: the agent changed the task through bd, which wins.
        yield* setState(record, outcome === "applied" ? "waiting" : "ended");
      } else if (event.payload.status === "resolved" && record.state === "waiting") {
        const outcome = yield* beads.resumeAfterAnswer(record);
        yield* setState(record, outcome === "applied" ? "working" : "ended");
      }
      return;
    }

    if (event.type !== "run.updated") return;
    const run = event.payload;
    switch (run.status) {
      case "starting":
      case "running":
        if (record.state === "finished") yield* setState(record, "working");
        return;
      case "failed":
        if (record.state === "finished") return;
        return yield* releaseFollowed(record, "thread-failed");
      case "interrupted":
        if (record.state === "finished") return;
        // A restart also interrupts runs and then continues them; only a stop someone asked for releases.
        if (yield* stoppedOnRequest(event.threadId, run.id)) {
          yield* releaseFollowed(record, "thread-interrupted");
        }
        return;
      case "completed": {
        if (record.state !== "working") return;
        if (yield* hasOtherActiveRun(event.threadId, run.id)) return;
        const shown = yield* beads.show({ directory: record.directory, taskId: record.taskId });
        const stillHeld = Option.exists(
          shown,
          (task) => task.status === "in_progress" && task.assignee === record.actor,
        );
        yield* setState(record, stillHeld ? "finished" : "ended");
        return;
      }
      default:
        return;
    }
  });

  const handle: Tasks["Service"]["handle"] = (event) =>
    threadLock.withLock(event.threadId, react(event)).pipe(
      Effect.catchCause((cause) =>
        Effect.logWarning("following an assigned task failed", {
          threadId: event.threadId,
          cause,
        }),
      ),
    );

  const start: Tasks["Service"]["start"] = Effect.fn("Tasks.start")(function* <E>(
    events: Stream.Stream<OrchestrationV2DomainEvent, E>,
  ) {
    const fibers = yield* FiberSet.make<void, never>();
    yield* forkParked(
      Stream.runForEach(events, (event) =>
        store.get(event.threadId).pipe(
          Effect.flatMap((record) =>
            Option.exists(record, (entry) => entry.state !== "ended")
              ? // Forked so a slow bd call delays only its own thread; the FIFO lock keeps each thread's events in order.
                FiberSet.run(fibers, handle(event), { startImmediately: true }).pipe(Effect.asVoid)
              : Effect.void,
          ),
        ),
      ).pipe(
        Effect.catchCause((cause) => Effect.logWarning("task event stream failed", { cause })),
      ),
    );
  });

  return Tasks.of({
    board,
    assign,
    close,
    release,
    deferStale,
    assignments: store.changes.pipe(
      Stream.map((records) => ({ assignments: records.map(TaskAssignments.toSummary) })),
    ),
    findAssignment: store.get,
    handle,
    start,
  });
});

export const layer = Layer.effect(Tasks, make);
