// @effect-diagnostics nodeBuiltinImport:off -- a job is a detached child writing to an open log file, and its exit codes arrive through a directory watch.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";

import { JobError } from "@t3tools/contracts";
import { signalProcessGroup } from "@t3tools/provider-core/server/processGroup";
import { AgentScope } from "@t3tools/shared/AgentScope";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Cause from "effect/Cause";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";

import * as ProcessRunner from "../processRunner.ts";

export interface ProcessIdentity {
  readonly pgid: number;
  /** As SessionProcessGroups reads it: clock ticks since boot on Linux, epoch seconds on macOS. */
  readonly startTime: number;
}

/** `unreadable`: the process table could not be read, which says nothing about the process. */
export type ProcessLookup = ProcessIdentity | "absent" | "unreadable";

export interface SpawnedJob {
  readonly pid: number;
  /** Completes when the process this server started exits. */
  readonly exited: Effect.Effect<void>;
}

export interface JobHostShape {
  /** This boot's id on Linux, where a start time counts from boot; null elsewhere. */
  readonly boot: string | null;
  readonly spawn: (input: {
    readonly id: string;
    readonly command: string;
    readonly cwd: string;
    readonly logFile: string;
    readonly exitFile: string;
  }) => Effect.Effect<SpawnedJob, JobError>;
  /** `absent` when no live process has this pid; a zombie counts as gone. */
  readonly identify: (pid: number) => Effect.Effect<ProcessLookup>;
  readonly signalGroup: (pgid: number, signal: "SIGTERM" | "SIGKILL") => void;
  /** Emits whenever an exit file may have appeared in `directory`. */
  readonly changes: (directory: string) => Stream.Stream<void>;
}

/**
 * Runs the command and then records its exit code, renamed into place so a reader never sees
 * half of it. With a trap set, SIGTERM to the group waits for the command instead of ending the
 * wrapper, and the command gets the default handler back.
 */
export const JOB_SCRIPT = [
  "trap : TERM INT HUP",
  '/bin/sh -c "$1"',
  "code=$?",
  'printf "%s\\n" "$code" >"$2.tmp" && mv -f "$2.tmp" "$2"',
].join("\n");

// /proc/<pid>/stat after comm: state, ppid, pgrp, … starttime (field 22).
export function parseLinuxStat(stat: string): ProcessLookup {
  const fields = stat
    .slice(stat.lastIndexOf(")") + 2)
    .trim()
    .split(/\s+/);
  if (fields[0] === "Z") return "absent";
  const pgid = Number(fields[2]);
  const startTime = Number(fields[19]);
  if (!Number.isSafeInteger(pgid) || !Number.isSafeInteger(startTime)) return "unreadable";
  return { pgid, startTime };
}

/** Parses the C-locale, UTC output of `ps -o pgid=,stat=,lstart= -p <pid>`. */
export function parsePsLine(output: string): ProcessLookup {
  const [pgid, stat, ...started] = output.trim().split(/\s+/);
  if (stat?.startsWith("Z")) return "absent";
  const start = DateTime.make(`${started.join(" ")} GMT`);
  const group = Number(pgid);
  if (Option.isNone(start) || !Number.isSafeInteger(group)) return "unreadable";
  return { pgid: group, startTime: DateTime.toEpochSeconds(start.value) };
}

export const make = Effect.gen(function* () {
  const platform = yield* HostProcess.Platform;
  const environment = yield* HostProcess.Environment;
  const agentScope = yield* AgentScope;
  const fs = yield* FileSystem.FileSystem;
  const runner = yield* ProcessRunner.ProcessRunner;

  const boot =
    platform === "linux"
      ? yield* fs.readFileString("/proc/sys/kernel/random/boot_id").pipe(
          Effect.map((text) => text.trim()),
          Effect.orElseSucceed(() => null),
        )
      : null;

  const identify: JobHostShape["identify"] = (pid) =>
    platform === "linux"
      ? fs.readFileString(`/proc/${pid}/stat`).pipe(
          Effect.map(parseLinuxStat),
          Effect.catch((error) =>
            Effect.succeed<ProcessLookup>(
              error.reason._tag === "NotFound" ? "absent" : "unreadable",
            ),
          ),
        )
      : runner
          .run({
            command: "ps",
            args: ["-o", "pgid=,stat=,lstart=", "-p", String(pid)],
            env: { LC_ALL: "C", TZ: "UTC0" },
            timeout: "5 seconds",
          })
          .pipe(
            // ps exits 1 with no output when no process has the pid.
            Effect.map((result): ProcessLookup =>
              result.code === 0
                ? parsePsLine(result.stdout)
                : result.code === 1 && result.stdout.trim() === ""
                  ? "absent"
                  : "unreadable",
            ),
            Effect.orElseSucceed((): ProcessLookup => "unreadable"),
          );

  const spawn: JobHostShape["spawn"] = Effect.fn("JobHost.spawn")(function* (input) {
    const launch = yield* agentScope.wrapJob({
      command: "/bin/sh",
      args: ["-c", JOB_SCRIPT, "z3code-job", input.command, input.exitFile],
      name: input.id,
    });
    const exited = yield* Deferred.make<void>();
    const pid = yield* Effect.callback<number, JobError>((resume) => {
      let log: number | undefined;
      try {
        log = NodeFS.openSync(input.logFile, "a", 0o600);
        // Detached: its own session and process group, which no session's stop reaches.
        const child = NodeChildProcess.spawn(launch.command, [...launch.args], {
          cwd: input.cwd,
          env: environment,
          detached: true,
          stdio: ["ignore", log, log],
        });
        child.once("spawn", () => resume(Effect.succeed(child.pid as number)));
        child.once("error", (error) =>
          resume(Effect.fail(new JobError({ message: error.message }))),
        );
        child.once("exit", () => Deferred.doneUnsafe(exited, Effect.void));
        child.unref();
      } catch (error) {
        resume(Effect.fail(new JobError({ message: String(error) })));
      } finally {
        if (log !== undefined) NodeFS.closeSync(log);
      }
    });
    return { pid, exited: Deferred.await(exited) };
  });

  const changes: JobHostShape["changes"] = (directory) =>
    Stream.callback<void>(
      (events) =>
        Effect.acquireRelease(
          Effect.sync(() => {
            // Every event counts: a platform may report the rename under either name, or none.
            const watcher = NodeFS.watch(directory, () => Queue.offerUnsafe(events, undefined));
            watcher.on("error", (error) => Queue.failCauseUnsafe(events, Cause.die(error)));
            return watcher;
          }),
          (watcher) => Effect.sync(() => watcher.close()),
        ),
      { bufferSize: 1, strategy: "sliding" },
    );

  return {
    boot,
    spawn,
    identify,
    signalGroup: (pgid, signal) => {
      // A group that exited since it was checked is no longer there to signal.
      try {
        signalProcessGroup(pgid, signal);
      } catch {}
    },
    changes,
  } satisfies JobHostShape;
});
