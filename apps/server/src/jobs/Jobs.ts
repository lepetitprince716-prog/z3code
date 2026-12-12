import {
  CommandId,
  Job,
  JobError,
  JobId,
  type JobLog,
  type JobRef,
  MessageId,
  type ThreadId,
} from "@t3tools/contracts";
import { writeFileStringAtomically } from "@t3tools/shared/atomicWrite";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";

import * as ServerConfig from "../config.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import { ServerActivation } from "../serverActivation.ts";
import * as JobHost from "./JobHost.ts";

export interface JobsShape {
  /** Starts `command` with `sh` in `cwd`, outside every session's process group. */
  readonly start: (input: {
    readonly threadId: ThreadId;
    readonly command: string;
    readonly cwd: string;
  }) => Effect.Effect<Job, JobError>;
  /** Stops a running job of the thread, only while its process is still the one recorded. */
  readonly stop: (input: {
    readonly threadId: ThreadId;
    readonly jobId: JobId;
    readonly by: "thread" | "user";
  }) => Effect.Effect<Job, JobError>;
  /** The thread's jobs, newest first. */
  readonly listForThread: (threadId: ThreadId) => Effect.Effect<ReadonlyArray<Job>>;
  readonly readLog: (ref: JobRef) => Effect.Effect<JobLog, JobError>;
}

export class Jobs extends Context.Service<Jobs, JobsShape>()("t3/jobs/Jobs") {}

const JobRecord = Schema.Struct({
  ...Job.fields,
  /** Null when the job had already exited before its start time could be read. */
  startTime: Schema.NullOr(Schema.Number),
  boot: Schema.NullOr(Schema.String),
  /** Whether its thread has been told that it ended, or did not need to be. */
  notified: Schema.Boolean,
});
type JobRecord = typeof JobRecord.Type;
const JobRecordJson = Schema.fromJsonString(JobRecord);
const decodeRecord = Schema.decodeUnknownOption(JobRecordJson);
const encodeRecord = Schema.encodeSync(JobRecordJson);

// Time a job has between SIGTERM and SIGKILL, and then to be seen gone.
export const STOP_GRACE = Duration.seconds(10);
export const KILL_WAIT = Duration.seconds(2);

const toJob = ({ startTime: _, boot: __, notified: ___, ...job }: JobRecord): Job => job;

const quote = (command: string) => {
  const line = command.replaceAll(/\s+/g, " ").trim();
  return line.length > 80 ? `${line.slice(0, 79)}…` : line;
};

export function exitMessage(job: Job): string {
  const head = `Job ${job.id} (\`${quote(job.command)}\`)`;
  const tail = `Log: ${job.logFile}`;
  if (job.state === "lost") return `${head} ended without recording an exit code. ${tail}`;
  const by = job.stoppedBy === "user" ? " after the user stopped it" : "";
  return job.exitCode === null
    ? `${head} was killed${by}. ${tail}`
    : `${head} exited with code ${job.exitCode}${by}. ${tail}`;
}

export const make = Effect.fn("Jobs.make")(function* (input: {
  readonly directory: string;
  readonly host: JobHost.JobHostShape;
}) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const threads = yield* ThreadManagementService.ThreadManagementService;
  const random = yield* SecureRandom.SecureRandom;
  const activation = (yield* ServerActivation) ?? Effect.void;
  const { directory, host } = input;
  const scope = yield* Effect.scope;
  // Exit files sit apart from the logs, so a job writing its log wakes no watcher.
  const exits = path.join(directory, "exits");
  yield* fs.makeDirectory(exits, { recursive: true }).pipe(Effect.orDie);

  const records = new Map<JobId, JobRecord>();
  const ended = new Map<JobId, Deferred.Deferred<void>>();
  const notifying = new Set<JobId>();
  const ownChildren = new Set<JobId>();
  // Jobs a thread is stopping: the stop's own result tells it whether the job ended.
  const answering = new Set<JobId>();
  const lock = yield* Semaphore.make(1);

  const fileOf = (id: JobId, kind: "json" | "log" | "exit") =>
    kind === "exit" ? path.join(exits, id) : path.join(directory, `${id}.${kind}`);

  const save = (record: JobRecord) =>
    writeFileStringAtomically({
      filePath: fileOf(record.id, "json"),
      contents: encodeRecord(record),
    }).pipe(
      Effect.provideService(FileSystem.FileSystem, fs),
      Effect.provideService(Path.Path, path),
      Effect.tap(() => Effect.sync(() => records.set(record.id, record))),
    );

  const track = Effect.fn("Jobs.track")(function* (record: JobRecord) {
    records.set(record.id, record);
    if (record.state === "running") ended.set(record.id, yield* Deferred.make<void>());
  });

  const readExitCode = (id: JobId) =>
    fs.readFileString(fileOf(id, "exit")).pipe(
      Effect.map((text) => (/^\d+\n$/.test(text) ? Number(text) : undefined)),
      Effect.orElseSucceed(() => undefined),
    );

  /**
   * `same` while the recorded process runs: same boot, pid and start time, and still its group's
   * leader. `unknown` when that cannot be told, and the job is left as it is. A child this server
   * started and has not seen exit keeps its pid, so it needs no start time.
   */
  const check = Effect.fn("Jobs.check")(function* (record: JobRecord) {
    if (record.boot !== host.boot) return "gone" as const;
    const found = yield* host.identify(record.pid);
    if (found === "unreadable") return "unknown" as const;
    if (found === "absent" || found.pgid !== record.pid) return "gone" as const;
    if (record.startTime === null) {
      return ownChildren.has(record.id) ? ("same" as const) : ("unknown" as const);
    }
    return found.startTime === record.startTime ? ("same" as const) : ("gone" as const);
  });

  /**
   * Tells the thread once that its job ended, with ids fixed by the job, so a resend after a
   * restart is the same message. Waits for the server to finish starting.
   */
  const tell = Effect.fn("Jobs.tell")(function* (record: JobRecord) {
    yield* activation;
    const shell = yield* threads
      .getThreadShell(record.threadId)
      .pipe(Effect.orElseSucceed(() => null));
    if (shell !== null && shell.deletedAt === null) {
      const sent = yield* threads
        .sendToThread({
          projectId: shell.projectId,
          threadId: record.threadId,
          commandId: CommandId.make(`job-exit:${record.id}`),
          messageId: MessageId.make(`job-exit-message:${record.id}`),
          text: exitMessage(toJob(record)),
          attachments: [],
          mode: "queue",
          createdBy: "system",
          creationSource: "server",
        })
        .pipe(Effect.exit);
      // Left unnotified, it is sent again when the server next starts.
      if (Exit.isFailure(sent)) {
        return yield* Effect.logWarning("Could not tell a thread that its job ended", {
          jobId: record.id,
          cause: sent.cause,
        });
      }
    }
    yield* lock.withPermits(1)(save({ ...(records.get(record.id) ?? record), notified: true }));
  });

  const notify = Effect.fn("Jobs.notify")(function* (id: JobId) {
    const record = records.get(id);
    if (record === undefined || record.state === "running" || record.notified) return;
    if (notifying.has(id) || answering.has(id)) return;
    notifying.add(id);
    yield* tell(record).pipe(
      Effect.catchCause((cause) =>
        Effect.logWarning("Could not record that a job's thread was told", { jobId: id, cause }),
      ),
      Effect.ensuring(Effect.sync(() => notifying.delete(id))),
    );
  });

  /**
   * Ends a running job once: with the exit code its wrapper recorded, or, when the process is
   * known to be gone without one, as killed by a stop or as lost. Succeeds with whether this call
   * ended it, so a second report of the same exit changes nothing.
   */
  const settle = (id: JobId, gone: boolean) =>
    lock
      .withPermits(1)(
        Effect.gen(function* () {
          const record = records.get(id);
          if (record?.state !== "running") return false;
          const exitCode = yield* readExitCode(id);
          if (exitCode === undefined && !gone) return false;
          yield* save({
            ...record,
            state: exitCode === undefined && record.stoppedBy === null ? "lost" : "exited",
            exitCode: exitCode ?? null,
            endedAt: DateTime.formatIso(yield* DateTime.now),
          });
          const done = ended.get(id);
          ended.delete(id);
          if (done !== undefined) yield* Deferred.succeed(done, undefined);
          return true;
        }),
      )
      .pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning("Could not record a job's exit", { jobId: id, cause }).pipe(
            Effect.as(false),
          ),
        ),
      );

  const settleAndNotify = (id: JobId, gone: boolean) =>
    settle(id, gone).pipe(Effect.flatMap((settled) => (settled ? notify(id) : Effect.void)));

  const running = () => [...records.values()].filter((record) => record.state === "running");

  const start: JobsShape["start"] = Effect.fn("Jobs.start")(function* ({ threadId, command, cwd }) {
    const id = JobId.make(Buffer.from(yield* random.randomBytes(6)).toString("hex"));
    const logFile = fileOf(id, "log");
    const startedAt = DateTime.formatIso(yield* DateTime.now);
    const child = yield* host
      .spawn({ id, command, cwd, logFile, exitFile: fileOf(id, "exit") })
      .pipe(
        Effect.mapError(
          (cause) => new JobError({ message: `Couldn't start the job: ${cause.message}` }),
        ),
      );
    ownChildren.add(id);
    // A job that already exited and was reaped has no start time left to read.
    const found = yield* host.identify(child.pid);
    const record: JobRecord = {
      id,
      threadId,
      command,
      cwd,
      logFile,
      pid: child.pid,
      startedAt,
      state: "running",
      exitCode: null,
      endedAt: null,
      stoppedBy: null,
      startTime: typeof found === "object" && found.pgid === child.pid ? found.startTime : null,
      boot: host.boot,
      notified: false,
    };
    yield* track(record);
    yield* lock
      .withPermits(1)(save(record))
      .pipe(
        Effect.mapError(
          (cause) =>
            new JobError({
              message: `The job started but could not be recorded: ${cause.message}`,
            }),
        ),
      );
    yield* child.exited.pipe(
      Effect.andThen(Effect.sync(() => ownChildren.delete(id))),
      Effect.andThen(settleAndNotify(id, true)),
      Effect.forkIn(scope),
    );
    return toJob(record);
  });

  const halt = Effect.fn("Jobs.halt")(function* (record: JobRecord, by: "thread" | "user") {
    const jobId = record.id;
    const done = ended.get(jobId);
    const before = done === undefined ? "gone" : yield* check(record);
    if (before === "unknown") {
      return yield* new JobError({
        message: "Couldn't read the job's process, so nothing was stopped. Try again.",
      });
    }
    if (done !== undefined && before === "same") {
      yield* lock
        .withPermits(1)(
          Effect.suspend(() => {
            const current = records.get(jobId);
            return current?.state === "running"
              ? save({ ...current, stoppedBy: current.stoppedBy ?? by })
              : Effect.void;
          }),
        )
        .pipe(
          Effect.mapError(
            (cause) => new JobError({ message: `Couldn't record the stop: ${cause.message}` }),
          ),
        );
      // Each signal goes only to the process recorded at start, checked again right before.
      for (const [signal, wait] of [
        ["SIGTERM", STOP_GRACE],
        ["SIGKILL", KILL_WAIT],
      ] as const) {
        if ((yield* check(record)) !== "same") break;
        host.signalGroup(record.pid, signal);
        if (Option.isSome(yield* Deferred.await(done).pipe(Effect.timeoutOption(wait)))) break;
      }
    }
    yield* settleAndNotify(jobId, (yield* check(record)) === "gone");
    // An ended job in a thread's own stop result is its answer; one still running tells it on exit.
    const result = yield* lock
      .withPermits(1)(
        Effect.suspend(() => {
          answering.delete(jobId);
          const current = records.get(jobId) ?? record;
          return by === "thread" && current.state !== "running" && !current.notified
            ? save({ ...current, notified: true }).pipe(Effect.as(current))
            : Effect.succeed(current);
        }),
      )
      .pipe(
        Effect.mapError(
          (cause) => new JobError({ message: `Couldn't record the stop: ${cause.message}` }),
        ),
      );
    return toJob(result);
  });

  const findJob = Effect.fn("Jobs.findJob")(function* ({ threadId, jobId }: JobRef) {
    const record = records.get(jobId);
    if (record === undefined || record.threadId !== threadId) {
      return yield* new JobError({ message: `This thread has no job ${jobId}.` });
    }
    return record;
  });

  const readLog: JobsShape["readLog"] = Effect.fn("Jobs.readLog")(function* (ref) {
    const job = yield* findJob(ref);
    return yield* Effect.gen(function* () {
      const file = yield* fs.open(fileOf(job.id, "log"), { flag: "r" });
      const size = Number((yield* file.stat).size);
      const offset = Math.max(0, size - 64 * 1024);
      if (offset > 0) yield* file.seek(BigInt(offset), "start");
      const bytes = size === 0 ? Option.none<Uint8Array>() : yield* file.readAlloc(size - offset);
      if (Option.isNone(bytes)) return { text: "", truncated: false };
      // A byte limit can land inside a multi-byte character.
      let start = 0;
      if (offset > 0) {
        while (((bytes.value[start] ?? 0) & 0xc0) === 0x80) start++;
      }
      return { text: new TextDecoder().decode(bytes.value.subarray(start)), truncated: offset > 0 };
    }).pipe(
      Effect.scoped,
      Effect.mapError(() => new JobError({ message: `Could not read the log for job ${job.id}.` })),
    );
  });

  const stop: JobsShape["stop"] = Effect.fn("Jobs.stop")(function* ({ threadId, jobId, by }) {
    const record = yield* findJob({ threadId, jobId });
    if (by === "thread") answering.add(jobId);
    return yield* halt(record, by).pipe(
      Effect.ensuring(
        Effect.suspend(() => {
          answering.delete(jobId);
          return notify(jobId);
        }),
      ),
    );
  });

  const listForThread: JobsShape["listForThread"] = Effect.fn("Jobs.listForThread")(
    function* (threadId) {
      const mine = () =>
        [...records.values()]
          .filter((record) => record.threadId === threadId)
          .toSorted((left, right) => right.startedAt.localeCompare(left.startedAt));
      // A wrapper killed outright leaves no exit code and no event; looking is how it is found.
      yield* Effect.forEach(
        mine().filter((record) => record.state === "running"),
        (record) =>
          check(record).pipe(
            Effect.flatMap((found) =>
              found === "gone" ? settleAndNotify(record.id, true) : Effect.void,
            ),
          ),
        { discard: true },
      );
      return mine().map(toJob);
    },
  );

  // Exit codes arrive as files; each change in their folder settles whatever has one. The watch
  // is open before the recorded jobs are checked, so no exit falls between the two.
  yield* host.changes(exits).pipe(
    Stream.runForEach(() =>
      Effect.forEach(running(), (record) => settleAndNotify(record.id, false), { discard: true }),
    ),
    Effect.catchCause((cause) => Effect.logWarning("Stopped watching jobs", { cause })),
    Effect.forkIn(scope, { startImmediately: true }),
  );

  for (const name of yield* fs.readDirectory(directory).pipe(Effect.orElseSucceed(() => []))) {
    if (!name.endsWith(".json")) continue;
    const text = yield* fs
      .readFileString(path.join(directory, name))
      .pipe(Effect.orElseSucceed(() => ""));
    const record = decodeRecord(text);
    if (Option.isSome(record)) yield* track(record.value);
  }
  // Found again by boot, pid and start time; one that is gone is lost and never stopped.
  for (const record of running()) {
    yield* settle(record.id, (yield* check(record)) === "gone");
  }
  yield* Effect.forEach(
    [...records.values()].filter((record) => record.state !== "running" && !record.notified),
    (record) => notify(record.id),
    { discard: true },
  ).pipe(Effect.forkIn(scope));

  return Jobs.of({ start, stop, listForThread, readLog });
});

export const layer = Layer.effect(
  Jobs,
  Effect.gen(function* () {
    const { stateDir } = yield* ServerConfig.ServerConfig;
    const path = yield* Path.Path;
    const host = yield* JobHost.make;
    return yield* make({ directory: path.join(stateDir, "jobs"), host });
  }),
);
