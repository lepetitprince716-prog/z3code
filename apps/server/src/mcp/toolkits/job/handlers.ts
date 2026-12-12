import { type JobError, OrchestratorMcpFailure } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";

import * as Jobs from "../../../jobs/Jobs.ts";
import { ProviderSessionManagerV2 } from "../../../orchestration-v2/ProviderSessionManager.ts";
import * as ProjectService from "../../../project/ProjectService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { assertFullAccess, loadCaller } from "../../threadAccess.ts";
import { JobToolkit } from "./tools.ts";

const failure = (code: OrchestratorMcpFailure["code"], message: string) =>
  new OrchestratorMcpFailure({ code, message });

const jobFailure = (error: JobError) => failure("orchestration_error", error.message);

const callingThread = McpInvocationContext.McpInvocationContext.pipe(
  Effect.flatMap((scope) => McpInvocationContext.requireThreadScope(scope, "Jobs")),
  Effect.map((scope) => scope.thread.threadId),
);

export const layer = McpToolAccess.toLayer(
  JobToolkit,
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;

    /** The real path of `cwd` when it lies inside the real path of the thread's workspace. */
    const resolveCwd = Effect.fn("job_start.resolveCwd")(function* (
      workspace: string,
      cwd: string | undefined,
    ) {
      const outside = failure("invalid_request", `cwd must be inside ${workspace}.`);
      const root = yield* fs.realPath(workspace).pipe(Effect.mapError(() => outside));
      const target = yield* fs
        .realPath(path.resolve(root, cwd ?? "."))
        .pipe(Effect.mapError(() => outside));
      const relative = path.relative(root, target);
      if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative))
        return yield* outside;
      return target;
    });

    return {
      processes: McpToolAccess.actsAsCaller(({ stop }) =>
        Effect.gen(function* () {
          const threadId = yield* callingThread;
          const sessions = yield* ProviderSessionManagerV2;
          if (stop !== undefined) {
            yield* assertFullAccess(
              yield* loadCaller(),
              "Stopping a process requires a full-access thread in default mode.",
            );
            const stopped = yield* sessions.stopThreadProcess({
              threadId,
              pid: stop.pid,
              startTime: stop.startTime,
            });
            if (!stopped)
              return yield* failure(
                "invalid_request",
                "That process is not a running child of this thread. List processes again.",
              );
          }
          const [session] = yield* sessions.threadProcessUsage([threadId]);
          if (!session) return yield* failure("orchestration_error", "Could not read the session.");
          const jobs = yield* Jobs.Jobs;
          return { session, jobs: yield* jobs.listForThread(threadId) };
        }),
      ),
      job_start: McpToolAccess.actsAsCaller(({ command, cwd }) =>
        Effect.gen(function* () {
          const caller = yield* loadCaller();
          yield* assertFullAccess(
            caller,
            `Only a full-access/default thread can start a job. This thread runs in ${caller.limits.runtimeMode}/${caller.limits.interactionMode}.`,
          );
          const thread = caller.caller;
          if (thread === undefined) return yield* failure("thread_not_found", "No thread.");
          const project = yield* ProjectService.ProjectService.pipe(
            Effect.flatMap((projects) => projects.getById(thread.projectId)),
            Effect.mapError((error) => failure("orchestration_error", error.message)),
          );
          const workspace = thread.worktreePath ?? Option.getOrUndefined(project)?.workspaceRoot;
          if (workspace === undefined) {
            return yield* failure("invalid_request", "This thread has no workspace.");
          }
          const jobs = yield* Jobs.Jobs;
          return yield* jobs
            .start({ threadId: thread.id, command, cwd: yield* resolveCwd(workspace, cwd) })
            .pipe(Effect.mapError(jobFailure));
        }),
      ),
      job_stop: McpToolAccess.actsAsCaller(({ jobId }) =>
        Effect.gen(function* () {
          const threadId = yield* callingThread;
          const jobs = yield* Jobs.Jobs;
          return yield* jobs
            .stop({ threadId, jobId, by: "thread" })
            .pipe(Effect.mapError(jobFailure));
        }),
      ),
    };
  }),
);
