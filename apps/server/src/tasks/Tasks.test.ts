import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import {
  BeadsTaskId,
  ProjectId,
  ProviderInstanceId,
  type OrchestrationV2DomainEvent,
  type Project,
  type ThreadId,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import * as ThreadLaunch from "../orchestration-v2/ThreadLaunchService.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ProcessRunner from "../processRunner.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as T3ProjectFileLoader from "../project/T3ProjectFileLoader.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as BeadsTasks from "./BeadsTasks.ts";
import * as TaskAssignments from "./TaskAssignments.ts";
import * as Tasks from "./Tasks.ts";

const DIR = "/work/tasks";
const projectId = ProjectId.make("project-1");
const project = {
  id: projectId,
  title: "Demo",
  workspaceRoot: "/work/demo-without-beads",
} as unknown as Project;
const modelSelection = { instanceId: ProviderInstanceId.make("codex"), model: "gpt-6.3" };
const taskId = BeadsTaskId.make("demo-a1");
const readyIssue = {
  id: "demo-a1",
  title: "Rewrite the parser",
  description: "Keep the old flags.",
  status: "open",
  updated_at: "2026-12-10T12:00:00Z",
};

interface World {
  readonly calls: Array<ReadonlyArray<string>>;
  /** Exit codes for `update`, in order; 0 once they run out. */
  updateCodes: Array<number>;
  shown: unknown;
  stopRequested: boolean;
  readonly launches: Array<ThreadLaunch.ThreadLaunchInput>;
  launchFails: boolean;
  fileMode?: "worktree" | "local" | undefined;
}

const makeWorld = (): World => ({
  calls: [],
  updateCodes: [],
  shown: [],
  stopRequested: false,
  launches: [],
  launchFails: false,
});

const layerFor = (world: World, settings: { readonly directory: string }) => {
  const run: ProcessRunner.ProcessRunner["Service"]["run"] = (input) =>
    Effect.sync(() => {
      world.calls.push(input.args.slice(6));
      const subcommand = input.args[6];
      let stdout = "";
      let code = 0;
      if (subcommand === "list") stdout = "[]";
      if (subcommand === "ready") stdout = JSON.stringify([readyIssue]);
      if (subcommand === "show") stdout = JSON.stringify(world.shown);
      if (subcommand === "update") code = world.updateCodes.shift() ?? 0;
      return {
        stdout,
        stderr: "",
        code: ChildProcessSpawner.ExitCode(code),
        timedOut: false,
        stdoutTruncated: false,
        stderrTruncated: false,
        stdoutInvalidUtf8: false,
        stderrInvalidUtf8: false,
      };
    });
  return Tasks.layer.pipe(
    Layer.provide(
      Layer.mergeAll(
        BeadsTasks.layer.pipe(
          Layer.provide(
            Layer.mergeAll(Layer.succeed(ProcessRunner.ProcessRunner, { run }), NodeServices.layer),
          ),
        ),
        TaskAssignments.layer,
        Layer.succeed(T3ProjectFileLoader.T3ProjectFileLoader, {
          load: (root) => {
            assert.strictEqual(root, project.workspaceRoot);
            return Effect.succeed(
              world.fileMode
                ? Option.some({ defaultThreadEnvMode: world.fileMode })
                : Option.none(),
            );
          },
        }),
        Layer.mock(ProjectService.ProjectService)({
          getById: (id) => Effect.succeed(id === projectId ? Option.some(project) : Option.none()),
        }),
        Layer.mock(ThreadLaunch.ThreadLaunchService)({
          resolveClientWorkspaceStrategy: (input) => Effect.succeed(input.workspaceStrategy),
          launch: (input) =>
            Effect.suspend(() => {
              world.launches.push(input);
              return world.launchFails
                ? Effect.die("provider would not start")
                : Effect.succeed({
                    threadId: input.threadId!,
                    projection: {} as never,
                    resumed: false,
                  });
            }),
        }),
        Layer.mock(ProjectionStore.ProjectionStoreV2)({
          getThreadRecords: ((
            _threadId: ThreadId,
            _fields: unknown,
            filter?: { turnItemTypes?: ReadonlyArray<string> },
          ) =>
            Effect.succeed({
              runs: [],
              turnItems:
                filter?.turnItemTypes?.[0] === "user_input_request"
                  ? [
                      {
                        type: "user_input_request",
                        questions: [{ question: "Which base model?\nSDXL or Flux, and why." }],
                      },
                    ]
                  : filter?.turnItemTypes?.[0] === "run_interrupt_request" && world.stopRequested
                    ? [{ type: "run_interrupt_request" }]
                    : [],
            })) as unknown as ProjectionStore.ProjectionStoreV2["Service"]["getThreadRecords"],
        }),
      ),
    ),
    Layer.provideMerge(ServerSettings.ServerSettingsService.layerTest({ tasks: settings })),
  );
};

const withTasks = (world: World, directory: string) =>
  layerFor(world, { directory }).pipe(Layer.provideMerge(SqlitePersistence.layerMemory));

const event = (threadId: ThreadId, type: string, payload: Record<string, unknown>) =>
  ({ type, threadId, runId: "run-1", payload }) as unknown as OrchestrationV2DomainEvent;
const question = (threadId: ThreadId, status: string) =>
  event(threadId, "runtime-request.updated", { id: "request-1", kind: "user_input", status });
const runStatus = (threadId: ThreadId, status: string) =>
  event(threadId, "run.updated", { id: "run-1", status });

const assignOnce = Effect.gen(function* () {
  const tasks = yield* Tasks.Tasks;
  return yield* tasks.assign({ projectId, taskId, modelSelection });
});

const actorOf = (threadId: ThreadId) =>
  `codex-gpt-6.3/z3code#${threadId.replace(/[^A-Za-z0-9]/g, "").slice(-6)}`;

describe("Tasks", () => {
  it.effect("runs no bd command until a directory is configured, then follows the setting", () => {
    const world = makeWorld();
    return Effect.gen(function* () {
      const tasks = yield* Tasks.Tasks;
      const settings = yield* ServerSettings.ServerSettingsService;
      assert.deepStrictEqual(yield* tasks.board({ projectId }), { enabled: false });
      assert.strictEqual(
        (yield* tasks.assign({ projectId, taskId, modelSelection }).pipe(Effect.flip)).reason,
        "off",
      );
      assert.deepStrictEqual(world.calls, []);

      yield* settings.updateSettings({ tasks: { directory: DIR } });
      const board = yield* tasks.board({ projectId });
      assert.isTrue(board.enabled);
      assert.deepStrictEqual(world.calls, [
        ["list", "--status", "blocked", "--limit", "0"],
        ["ready"],
      ]);
    }).pipe(Effect.provide(withTasks(world, "")));
  });

  it.effect("stores the claim before the thread starts with the task as its first message", () => {
    const world = makeWorld();
    return Effect.gen(function* () {
      const tasks = yield* Tasks.Tasks;
      const result = yield* assignOnce;
      const actor = actorOf(result.threadId);
      assert.deepStrictEqual(world.calls.slice(2), [
        [
          "update",
          "demo-a1",
          "--if-status",
          "open",
          "--if-assignee",
          "",
          "--status",
          "in_progress",
          "--assignee",
          actor,
        ],
        [
          "update",
          "demo-a1",
          "--if-assignee",
          actor,
          `--append-notes=z3code thread ${result.threadId} (codex gpt-6.3)`,
          "--assignee",
          actor,
        ],
      ]);
      const [launch] = world.launches;
      assert.strictEqual(launch?.threadId, result.threadId);
      assert.deepStrictEqual(launch?.workspaceStrategy, { type: "worktree", baseRef: "HEAD" });
      assert.strictEqual(
        launch?.initialMessage?.text,
        "demo-a1: Rewrite the parser\n\nKeep the old flags.",
      );
      assert.strictEqual(result.assignment.state, "working");
      const found = yield* tasks.findAssignment(result.threadId);
      const path = yield* Path.Path;
      assert.deepStrictEqual(
        Option.map(found, (claim) => [claim.actor, claim.directory, claim.taskId]),
        Option.some([actor, path.resolve(DIR), taskId]),
      );
    }).pipe(Effect.provide(Layer.merge(withTasks(world, DIR), NodeServices.layer)));
  });

  it.effect("uses the project's workspace for assignment, with thin mode taking precedence", () =>
    Effect.gen(function* () {
      for (const [fileMode, setting, thinMode, expected] of [
        ["local", null, false, "root"],
        ["worktree", null, false, "worktree"],
        ["worktree", "local", false, "root"],
        ["local", "worktree", false, "worktree"],
        ["worktree", "worktree", true, "root"],
      ] as const) {
        const world = makeWorld();
        world.fileMode = fileMode;
        yield* Effect.gen(function* () {
          const settings = yield* ServerSettings.ServerSettingsService;
          yield* settings.updateSettings({ defaultThreadEnvMode: setting, thinMode });
          yield* assignOnce;
          assert.strictEqual(world.launches[0]?.workspaceStrategy.type, expected);
        }).pipe(Effect.provide(withTasks(world, DIR)));
      }
    }),
  );

  it.effect("releases the claim and ends the assignment when the thread does not start", () => {
    const world = makeWorld();
    world.launchFails = true;
    return Effect.gen(function* () {
      const tasks = yield* Tasks.Tasks;
      const exit = yield* Effect.exit(assignOnce);
      assert.isTrue(exit._tag === "Failure");
      const [launch] = world.launches;
      const threadId = launch!.threadId!;
      assert.deepStrictEqual(world.calls.at(-1)?.slice(0, 5), [
        "update",
        "demo-a1",
        "--if-status",
        "in_progress",
        "--if-assignee",
      ]);
      const ended = Option.getOrThrow(yield* tasks.findAssignment(threadId));
      assert.strictEqual("state" in ended ? ended.state : undefined, "ended");
    }).pipe(Effect.provide(withTasks(world, DIR)));
  });

  it.effect(
    "releases a task z3code blocked from blocked when the user stops, across a restart, never resuming it first",
    () => {
      const world = makeWorld();
      return Effect.gen(function* () {
        const { threadId } = yield* assignOnce.pipe(
          Effect.tap(({ threadId }) =>
            Effect.gen(function* () {
              const tasks = yield* Tasks.Tasks;
              yield* tasks.handle(question(threadId, "pending"));
            }),
          ),
          Effect.provide(layerFor(world, { directory: DIR })),
        );
        const actor = actorOf(threadId);
        const afterBlock = world.calls.length;

        // A new instance reads the claim back from the database, as after a server restart.
        yield* Effect.gen(function* () {
          const tasks = yield* Tasks.Tasks;
          world.stopRequested = true;
          yield* tasks.handle(question(threadId, "cancelled"));
          yield* tasks.handle(runStatus(threadId, "interrupted"));
          yield* tasks.handle(runStatus(threadId, "failed"));
        }).pipe(Effect.provide(layerFor(world, { directory: DIR })));

        assert.deepStrictEqual(world.calls[afterBlock - 1], [
          "update",
          "demo-a1",
          "--if-status",
          "in_progress",
          "--if-assignee",
          actor,
          "--append-notes=Which base model?",
          "--status",
          "blocked",
        ]);
        assert.deepStrictEqual(world.calls.slice(afterBlock), [
          [
            "update",
            "demo-a1",
            "--if-status",
            "blocked",
            "--if-assignee",
            actor,
            `--append-notes=z3code thread ${threadId} was interrupted; claim released`,
            "--status",
            "open",
            "--assignee",
            "",
          ],
        ]);
      }).pipe(Effect.provide(SqlitePersistence.layerMemory));
    },
  );

  it.effect("notes only the departure and final result of an outgoing task at home", () => {
    const world = makeWorld();
    return Effect.gen(function* () {
      const tasks = yield* Tasks.Tasks;
      const { threadId } = yield* assignOnce;
      const actor = actorOf(threadId);
      const card = {
        id: "handoff-1",
        task: { id: taskId, home: "desk" },
        from: { environmentId: "desk" },
        to: { environmentId: "lab" },
      };
      const record = (direction: string, targetThreadId?: string, status?: string) =>
        tasks.handle(
          event(threadId, "turn-item.updated", {
            type: "workstation_handoff",
            handoff: {
              direction,
              card,
              targetThreadId,
              updates: status ? [{ status, note: "Build passed.\nMore detail." }] : [],
            },
          }),
        );
      world.calls.length = 0;
      yield* record("draft");
      yield* record("outgoing");
      yield* record("incoming", "other");
      yield* record("outgoing", "child");
      yield* record("outgoing", "child", "running");
      yield* record("outgoing", "child", "returned");
      assert.deepStrictEqual(world.calls, [
        [
          "update",
          taskId,
          "--if-assignee",
          actor,
          "--append-notes=Sent to lab, thread child",
          "--assignee",
          actor,
        ],
        [
          "update",
          taskId,
          "--if-assignee",
          actor,
          "--append-notes=Returned from lab, thread child: Build passed.",
          "--assignee",
          actor,
        ],
      ]);
    }).pipe(Effect.provide(withTasks(world, DIR)));
  });

  it.effect("leaves a task alone once bd shows that the agent changed it", () => {
    const world = makeWorld();
    return Effect.gen(function* () {
      const tasks = yield* Tasks.Tasks;
      const { threadId } = yield* assignOnce;
      const afterAssign = world.calls.length;
      world.updateCodes = [13];
      yield* tasks.handle(question(threadId, "pending"));
      yield* tasks.handle(question(threadId, "resolved"));
      yield* tasks.handle(runStatus(threadId, "failed"));
      assert.strictEqual(world.calls.length, afterAssign + 1);
    }).pipe(Effect.provide(withTasks(world, DIR)));
  });

  it.effect("keeps the claim through a restart's interruption and resumes after an answer", () => {
    const world = makeWorld();
    return Effect.gen(function* () {
      const tasks = yield* Tasks.Tasks;
      const { threadId } = yield* assignOnce;
      const afterAssign = world.calls.length;
      yield* tasks.handle(runStatus(threadId, "interrupted"));
      assert.strictEqual(world.calls.length, afterAssign);
      yield* tasks.handle(question(threadId, "pending"));
      yield* tasks.handle(question(threadId, "resolved"));
      assert.deepStrictEqual(world.calls.at(-1), [
        "update",
        "demo-a1",
        "--if-status",
        "blocked",
        "--if-assignee",
        actorOf(threadId),
        "--status",
        "in_progress",
      ]);
    }).pipe(Effect.provide(withTasks(world, DIR)));
  });

  it.effect("offers Close only while bd still shows the finished thread's claim", () => {
    const world = makeWorld();
    return Effect.gen(function* () {
      const tasks = yield* Tasks.Tasks;
      const first = yield* assignOnce;
      world.shown = [{ ...readyIssue, status: "in_progress", assignee: actorOf(first.threadId) }];
      assert.strictEqual(
        (yield* tasks.close(first.threadId).pipe(Effect.flip)).reason,
        "not-finished",
      );
      yield* tasks.handle(runStatus(first.threadId, "completed"));
      const closed = yield* tasks.close(first.threadId);
      assert.deepStrictEqual([closed.outcome, closed.assignment.state], ["applied", "ended"]);
      assert.deepStrictEqual(world.calls.at(-1)?.slice(-2), ["--status", "closed"]);
      assert.strictEqual(
        (yield* tasks.release(first.threadId).pipe(Effect.flip)).reason,
        "not-finished",
      );

      // The agent closed its task itself: nothing is offered and nothing is written.
      const second = yield* assignOnce;
      world.shown = { ...readyIssue, status: "closed" };
      const beforeCompletion = world.calls.length;
      yield* tasks.handle(runStatus(second.threadId, "completed"));
      assert.deepStrictEqual(world.calls.slice(beforeCompletion), [["show", "demo-a1"]]);
      const ended = Option.getOrThrow(yield* tasks.findAssignment(second.threadId));
      assert.strictEqual("state" in ended ? ended.state : undefined, "ended");
    }).pipe(Effect.provide(withTasks(world, DIR)));
  });
});
