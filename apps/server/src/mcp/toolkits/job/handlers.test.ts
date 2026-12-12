import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import {
  EnvironmentId,
  type Job,
  JobId,
  type Project,
  ProviderInstanceId,
  type ProviderInteractionMode,
  type RuntimeMode,
  ThreadId,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Stream from "effect/Stream";

import * as Jobs from "../../../jobs/Jobs.ts";
import { ProviderSessionManagerV2 } from "../../../orchestration-v2/ProviderSessionManager.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as ProjectService from "../../../project/ProjectService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import * as McpToolAccessTestkit from "../../McpToolAccess.testkit.ts";
import * as JobHandlers from "./handlers.ts";
import { JobToolkit } from "./tools.ts";

const threadId = ThreadId.make("thread:jobs");

interface Modes {
  readonly runtimeMode: RuntimeMode;
  readonly interactionMode: ProviderInteractionMode;
}

/** Calls the job tools as a live thread in `modes` whose project folder is `workspace`. */
const callAs = (modes: Modes, workspace: string) =>
  Effect.gen(function* () {
    const started: Array<{ readonly command: string; readonly cwd: string }> = [];
    const stopped: Array<{ readonly threadId: ThreadId; readonly by: string }> = [];
    const children: Array<{
      readonly threadId: ThreadId;
      readonly pid: number;
      readonly startTime: number;
    }> = [];
    const job: Job = {
      id: JobId.make("0a1b2c3d4e5f"),
      threadId,
      command: "train",
      cwd: workspace,
      logFile: "/state/jobs/0a1b2c3d4e5f.log",
      pid: 4100,
      startedAt: "2026-01-01T00:00:00.000Z",
      state: "running",
      exitCode: null,
      endedAt: null,
      stoppedBy: null,
    };
    const toolkit = yield* JobToolkit.pipe(
      Effect.provide(McpToolAccess.HandlersLayer.layer(JobHandlers.layer)),
    );
    const call = (name: "job_start" | "job_stop" | "processes", params: object) =>
      toolkit.handle(name, params as never).pipe(
        Stream.unwrap,
        Stream.runCollect,
        Effect.map((results) => results.at(-1)?.result),
        Effect.orDie,
        Effect.provide(
          Layer.mergeAll(
            Layer.succeed(McpInvocationContext.McpInvocationContext, {
              environmentId: EnvironmentId.make("environment:jobs"),
              requestNamespace: "provider-session:jobs",
              thread: {
                threadId,
                providerSessionId: "provider-session:jobs",
                providerInstanceId: ProviderInstanceId.make("codex"),
              },
              client: undefined,
              capabilities: new Set(["orchestration"] as const),
              issuedAt: 0,
            }),
            Layer.mock(ThreadManagementService.ThreadManagementService)({
              getThreadShell: () =>
                Effect.succeed(McpToolAccessTestkit.liveThreadShell(threadId, modes)),
            }),
            Layer.mock(ProjectService.ProjectService)({
              getById: () => Effect.succeedSome({ workspaceRoot: workspace } as Project),
            }),
            Layer.mock(Jobs.Jobs)({
              listForThread: (id) => Effect.succeed(id === threadId ? [job] : []),
              start: (input) => Effect.sync(() => started.push(input)).pipe(Effect.as(job)),
              stop: (input) => Effect.sync(() => stopped.push(input)).pipe(Effect.as(job)),
            }),
            Layer.mock(ProviderSessionManagerV2)({
              threadProcessUsage: (ids) =>
                Effect.succeed(
                  ids.map((threadId) => ({
                    threadId,
                    state: "active" as const,
                    processCount: 0,
                    residentBytes: 0,
                    processes: [],
                  })),
                ),
              stopThreadProcess: (input) =>
                Effect.sync(() => {
                  children.push(input);
                  return input.pid === 4101 && input.startTime === 312;
                }),
            }),
          ),
        ),
      );
    return { call, started, stopped, children };
  });

const workspaceFixture = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "z3code-job-" }));
  const workspace = path.join(root, "workspace");
  yield* fs.makeDirectory(path.join(workspace, "runs"), { recursive: true });
  yield* fs.makeDirectory(path.join(root, "elsewhere"));
  yield* fs.symlink(path.join(root, "elsewhere"), path.join(workspace, "out"));
  return { root, workspace };
});

it.effect("processes lists jobs separately and only stops an identified child of this thread", () =>
  Effect.gen(function* () {
    const { workspace } = yield* workspaceFixture;
    const stop = { pid: 4101, startTime: 312 };
    const plan = yield* callAs({ runtimeMode: "full-access", interactionMode: "plan" }, workspace);
    expect(yield* plan.call("processes", {})).toMatchObject({
      session: { threadId, processes: [] },
      jobs: [{ threadId, pid: 4100 }],
    });
    expect(yield* plan.call("processes", { stop })).toMatchObject({ code: "capability_denied" });
    expect(plan.children).toEqual([]);
    const full = yield* callAs(
      { runtimeMode: "full-access", interactionMode: "default" },
      workspace,
    );
    const stale = { ...stop, startTime: 311 };
    expect(yield* full.call("processes", { stop: stale })).toMatchObject({
      code: "invalid_request",
    });
    expect(yield* full.call("processes", { stop })).toMatchObject({ session: { threadId } });
    expect(full.children).toEqual([
      { threadId, ...stale },
      { threadId, ...stop },
    ]);
    expect(full.stopped).toEqual([]);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect("job_start needs a full-access/default thread", () =>
  Effect.gen(function* () {
    const { workspace } = yield* workspaceFixture;
    for (const modes of [
      { runtimeMode: "approval-required", interactionMode: "default" },
      { runtimeMode: "auto", interactionMode: "default" },
      { runtimeMode: "full-access", interactionMode: "plan" },
    ] as const) {
      const tools = yield* callAs(modes, workspace);
      const refused = yield* tools.call("job_start", { command: "train" });
      expect(refused).toMatchObject({ code: "capability_denied" });
      expect(tools.started).toEqual([]);
    }
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect("job_start runs only inside the thread's workspace", () =>
  Effect.gen(function* () {
    const path = yield* Path.Path;
    const { workspace } = yield* workspaceFixture;
    const tools = yield* callAs(
      { runtimeMode: "full-access", interactionMode: "default" },
      workspace,
    );
    for (const cwd of ["..", "/", "out"]) {
      expect(yield* tools.call("job_start", { command: "train", cwd })).toMatchObject({
        code: "invalid_request",
      });
    }
    expect(tools.started).toEqual([]);

    yield* tools.call("job_start", { command: "train" });
    yield* tools.call("job_start", { command: "train", cwd: "runs" });
    expect(tools.started).toEqual([
      { threadId, command: "train", cwd: workspace },
      { threadId, command: "train", cwd: path.join(workspace, "runs") },
    ]);

    yield* tools.call("job_stop", { jobId: "0a1b2c3d4e5f" });
    expect(tools.stopped).toEqual([{ threadId, jobId: "0a1b2c3d4e5f", by: "thread" }]);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
