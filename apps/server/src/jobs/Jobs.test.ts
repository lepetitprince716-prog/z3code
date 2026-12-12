import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import { type Job, type JobId, ProjectId, ThreadId } from "@t3tools/contracts";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Queue from "effect/Queue";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";

import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as ProcessRunner from "../processRunner.ts";
import * as JobHost from "./JobHost.ts";
import * as Jobs from "./Jobs.ts";

const threadId = ThreadId.make("thread:jobs");
const otherThreadId = ThreadId.make("thread:other");
const projectId = ProjectId.make("project:jobs");

/** The machine's process table; nothing real is started or signalled. */
interface Machine {
  readonly table: Map<number, JobHost.ProcessIdentity>;
  /** Pids whose process cannot be read right now, as when ps fails. */
  readonly unreadable: Set<number>;
  readonly exits: Map<number, Deferred.Deferred<void>>;
  readonly exitFiles: Map<number, string>;
  /** Every signal sent, in order; a test takes them from `signalled` to react. */
  readonly signals: Array<readonly [number, string]>;
  readonly signalled: Queue.Queue<readonly [number, string]>;
  boot: string | null;
  nextPid: number;
}

const makeMachine = Effect.gen(function* () {
  const machine: Machine = {
    table: new Map(),
    unreadable: new Set(),
    exits: new Map(),
    exitFiles: new Map(),
    signals: [],
    signalled: yield* Queue.unbounded<readonly [number, string]>(),
    boot: null,
    nextPid: 4100,
  };
  return machine;
});

/** One server's view of the machine, with its own watch of the exits folder. */
const hostOn = (machine: Machine) =>
  Effect.gen(function* () {
    const changes = yield* Queue.unbounded<void>();
    const host: JobHost.JobHostShape = {
      boot: machine.boot,
      spawn: (input) =>
        Effect.gen(function* () {
          const pid = machine.nextPid++;
          machine.table.set(pid, { pgid: pid, startTime: pid * 7 });
          const exited = yield* Deferred.make<void>();
          machine.exits.set(pid, exited);
          machine.exitFiles.set(pid, input.exitFile);
          return { pid, exited: Deferred.await(exited) };
        }),
      identify: (pid) =>
        Effect.sync(() =>
          machine.unreadable.has(pid) ? "unreadable" : (machine.table.get(pid) ?? "absent"),
        ),
      signalGroup: (pgid, signal) => {
        machine.signals.push([pgid, signal]);
        Queue.offerUnsafe(machine.signalled, [pgid, signal]);
      },
      changes: () => Stream.fromQueue(changes),
    };
    return { host, changed: Queue.offer(changes, undefined) };
  });

/** The job's wrapper writing its exit code as it ends. */
const exitWith = (machine: Machine, job: Job, code: number) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    yield* fs.writeFileString(machine.exitFiles.get(job.pid)!, `${code}\n`);
    machine.table.delete(job.pid);
  });

const makeThreads = Effect.gen(function* () {
  const sent = yield* Queue.unbounded<ThreadManagementService.ThreadManagementSendInput>();
  const layer = Layer.mock(ThreadManagementService.ThreadManagementService)({
    getThreadShell: (id) => Effect.succeed({ id, projectId, deletedAt: null } as never),
    sendToThread: (input) => Queue.offer(sent, input).pipe(Effect.as({} as never)),
  });
  return { sent, layer };
});

const startServer = (input: {
  readonly directory: string;
  readonly machine: Machine;
  readonly threads: Layer.Layer<ThreadManagementService.ThreadManagementService>;
}) =>
  Effect.gen(function* () {
    const { host, changed } = yield* hostOn(input.machine);
    const jobs = yield* Jobs.make({ directory: input.directory, host }).pipe(
      Effect.provide(input.threads),
    );
    return { jobs, changed };
  });

const layer = Layer.mergeAll(NodeServices.layer, NodeCrypto.layer);

const tempDirectory = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  return yield* fs.makeTempDirectoryScoped({ prefix: "z3code-jobs-" });
});

describe("Jobs", () => {
  it.effect("wakes its thread once per exit, with the exit code and the log", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine;
      const threads = yield* makeThreads;
      const { jobs, changed } = yield* startServer({
        directory: yield* tempDirectory,
        machine,
        threads: threads.layer,
      });
      const first = yield* jobs.start({ threadId, command: "python train.py", cwd: "/work" });
      const second = yield* jobs.start({ threadId, command: "make", cwd: "/work" });

      yield* exitWith(machine, first, 3);
      yield* changed;
      const told = yield* Queue.take(threads.sent);
      expect(told).toMatchObject({
        threadId,
        projectId,
        mode: "queue",
        commandId: `job-exit:${first.id}`,
        messageId: `job-exit-message:${first.id}`,
      });
      expect(told.text).toBe(
        `Job ${first.id} (\`python train.py\`) exited with code 3. Log: ${first.logFile}`,
      );

      // The same exit reported again, by the process and by the folder, tells nobody twice.
      yield* Deferred.succeed(machine.exits.get(first.pid)!, undefined);
      yield* changed;
      yield* exitWith(machine, second, 0);
      yield* changed;
      expect((yield* Queue.take(threads.sent)).commandId).toBe(`job-exit:${second.id}`);
      expect(yield* Queue.size(threads.sent)).toBe(0);

      const listed = yield* jobs.listForThread(threadId);
      expect(listed.map((job) => [job.id, job.state, job.exitCode])).toEqual(
        expect.arrayContaining([
          [first.id, "exited", 3],
          [second.id, "exited", 0],
        ]),
      );
    }).pipe(Effect.scoped, Effect.provide(layer)),
  );

  it.effect("shows only the end of the requested thread's log, on a character boundary", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const { jobs } = yield* startServer({
        directory: yield* tempDirectory,
        machine: yield* makeMachine,
        threads: (yield* makeThreads).layer,
      });
      const job = yield* jobs.start({ threadId, command: "make", cwd: "/work" });
      const ref = { threadId, jobId: job.id };
      yield* fs.writeFileString(job.logFile, "");
      expect(yield* jobs.readLog(ref)).toEqual({ text: "", truncated: false });
      const tail = "a".repeat(64 * 1024 - 1);
      yield* fs.writeFileString(job.logFile, `start界${tail}`);
      expect(yield* jobs.readLog(ref)).toEqual({ text: tail, truncated: true });
      expect(yield* Effect.flip(jobs.readLog({ ...ref, threadId: otherThreadId }))).toMatchObject({
        _tag: "JobError",
      });
    }).pipe(Effect.scoped, Effect.provide(layer)),
  );

  it.effect("finds jobs again after a restart by boot, pid and start time", () =>
    Effect.gen(function* () {
      const directory = yield* tempDirectory;
      const machine = yield* makeMachine;
      machine.boot = "boot-1";
      const threads = yield* makeThreads;
      const before = yield* Scope.make();
      const { jobs } = yield* startServer({ directory, machine, threads: threads.layer }).pipe(
        Scope.provide(before),
      );
      const kept = yield* jobs.start({ threadId, command: "train", cwd: "/work" });
      const finished = yield* jobs.start({ threadId, command: "build", cwd: "/work" });
      const replaced = yield* jobs.start({ threadId, command: "serve", cwd: "/work" });
      yield* Scope.close(before, Exit.void);

      // While no server ran: one job ended, and another pid now names a different process.
      yield* exitWith(machine, finished, 1);
      machine.table.set(replaced.pid, { pgid: replaced.pid, startTime: replaced.pid * 7 + 1 });

      const after = yield* startServer({ directory, machine, threads: threads.layer });
      const states = new Map(
        (yield* after.jobs.listForThread(threadId)).map((job) => [job.id, job]),
      );
      expect(states.get(kept.id)?.state).toBe("running");
      expect(states.get(finished.id)).toMatchObject({ state: "exited", exitCode: 1 });
      expect(states.get(replaced.id)).toMatchObject({ state: "lost", exitCode: null });
      const told = [yield* Queue.take(threads.sent), yield* Queue.take(threads.sent)];
      expect(told.map((input) => input.text).toSorted()).toEqual(
        [
          `Job ${finished.id} (\`build\`) exited with code 1. Log: ${finished.logFile}`,
          `Job ${replaced.id} (\`serve\`) ended without recording an exit code. Log: ${replaced.logFile}`,
        ].toSorted(),
      );
      // A lost job is never stopped.
      yield* after.jobs.stop({ threadId, jobId: replaced.id, by: "user" });
      expect(machine.signals).toEqual([]);

      // The job that kept running wakes its thread when it exits, with this server watching.
      yield* exitWith(machine, kept, 0);
      yield* after.changed;
      expect((yield* Queue.take(threads.sent)).commandId).toBe(`job-exit:${kept.id}`);

      // After a reboot a pid and start time can repeat; the boot id tells the two apart.
      const third = yield* startServer({ directory, machine, threads: threads.layer });
      const rebooted = yield* third.jobs.start({ threadId, command: "sleep", cwd: "/work" });
      machine.boot = "boot-2";
      const afterReboot = yield* startServer({ directory, machine, threads: threads.layer });
      const found = (yield* afterReboot.jobs.listForThread(threadId)).find(
        (job) => job.id === rebooted.id,
      );
      expect(found?.state).toBe("lost");
    }).pipe(Effect.scoped, Effect.provide(layer)),
  );

  it.effect("stops only its own thread's job, and only while it is still that process", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine;
      const threads = yield* makeThreads;
      const { jobs } = yield* startServer({
        directory: yield* tempDirectory,
        machine,
        threads: threads.layer,
      });
      const job = yield* jobs.start({ threadId, command: "train", cwd: "/work" });

      const foreign = yield* jobs
        .stop({ threadId: otherThreadId, jobId: job.id, by: "thread" })
        .pipe(Effect.flip);
      expect(foreign.message).toBe(`This thread has no job ${job.id}.`);
      const unknown = yield* jobs
        .stop({ threadId, jobId: "000000000000" as JobId, by: "thread" })
        .pipe(Effect.flip);
      expect(unknown._tag).toBe("JobError");

      // Same pid, another start time: a different process that is never signalled.
      machine.table.set(job.pid, { pgid: job.pid, startTime: job.pid * 7 + 5 });
      const stopped = yield* jobs.stop({ threadId, jobId: job.id, by: "thread" });
      expect(stopped).toMatchObject({ state: "lost", stoppedBy: null });
      expect(machine.signals).toEqual([]);
    }).pipe(Effect.scoped, Effect.provide(layer)),
  );

  it.effect("a process that cannot be read is left running, unsignalled and untold", () =>
    Effect.gen(function* () {
      const directory = yield* tempDirectory;
      const machine = yield* makeMachine;
      const threads = yield* makeThreads;
      const before = yield* Scope.make();
      const first = yield* startServer({ directory, machine, threads: threads.layer }).pipe(
        Scope.provide(before),
      );
      const job = yield* first.jobs.start({ threadId, command: "train", cwd: "/work" });
      machine.unreadable.add(job.pid);

      expect((yield* first.jobs.listForThread(threadId))[0]?.state).toBe("running");
      const refused = yield* first.jobs
        .stop({ threadId, jobId: job.id, by: "user" })
        .pipe(Effect.flip);
      expect(refused.message).toBe(
        "Couldn't read the job's process, so nothing was stopped. Try again.",
      );
      yield* Scope.close(before, Exit.void);

      const after = yield* startServer({ directory, machine, threads: threads.layer });
      expect((yield* after.jobs.listForThread(threadId))[0]?.state).toBe("running");
      expect(machine.signals).toEqual([]);
      expect(yield* Queue.size(threads.sent)).toBe(0);

      // Once it can be read again it is stopped as usual.
      machine.unreadable.delete(job.pid);
      const stopping = yield* after.jobs
        .stop({ threadId, jobId: job.id, by: "user" })
        .pipe(Effect.forkScoped);
      expect(yield* Queue.take(machine.signalled)).toEqual([job.pid, "SIGTERM"]);
      yield* exitWith(machine, job, 143);
      yield* after.changed;
      expect(yield* Fiber.join(stopping)).toMatchObject({ state: "exited", exitCode: 143 });
    }).pipe(Effect.scoped, Effect.provide(layer)),
  );

  it.effect("a stop the thread asks for sends SIGTERM, then SIGKILL after the grace", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine;
      const threads = yield* makeThreads;
      const { jobs } = yield* startServer({
        directory: yield* tempDirectory,
        machine,
        threads: threads.layer,
      });
      const job = yield* jobs.start({ threadId, command: "train", cwd: "/work" });
      const stopping = yield* jobs
        .stop({ threadId, jobId: job.id, by: "thread" })
        .pipe(Effect.forkScoped);
      // The job ignores SIGTERM and dies only to SIGKILL.
      expect(yield* Queue.take(machine.signalled)).toEqual([job.pid, "SIGTERM"]);
      yield* TestClock.adjust(Jobs.STOP_GRACE);
      expect(yield* Queue.take(machine.signalled)).toEqual([job.pid, "SIGKILL"]);
      machine.table.delete(job.pid);
      yield* TestClock.adjust(Jobs.KILL_WAIT);
      const stopped = yield* Fiber.join(stopping);

      expect(stopped).toMatchObject({ state: "exited", exitCode: null, stoppedBy: "thread" });
      // job_stop answers the thread itself, so no message wakes it.
      expect(yield* Queue.size(threads.sent)).toBe(0);
    }).pipe(Effect.scoped, Effect.provide(layer)),
  );

  it.effect("a thread's stop that returns before the job ends still tells it of the exit", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine;
      const threads = yield* makeThreads;
      const { jobs } = yield* startServer({
        directory: yield* tempDirectory,
        machine,
        threads: threads.layer,
      });

      // Still there two seconds after SIGKILL, as a job freeing a lot of memory can be.
      const slow = yield* jobs.start({ threadId, command: "train", cwd: "/work" });
      const stoppingSlow = yield* jobs
        .stop({ threadId, jobId: slow.id, by: "thread" })
        .pipe(Effect.forkScoped);
      expect(yield* Queue.take(machine.signalled)).toEqual([slow.pid, "SIGTERM"]);
      yield* TestClock.adjust(Jobs.STOP_GRACE);
      expect(yield* Queue.take(machine.signalled)).toEqual([slow.pid, "SIGKILL"]);
      yield* TestClock.adjust(Jobs.KILL_WAIT);
      expect(yield* Fiber.join(stoppingSlow)).toMatchObject({
        state: "running",
        stoppedBy: "thread",
      });

      // Unreadable after SIGTERM: nothing more is sent and the stop returns with the job running.
      const unclear = yield* jobs.start({ threadId, command: "serve", cwd: "/work" });
      const stoppingUnclear = yield* jobs
        .stop({ threadId, jobId: unclear.id, by: "thread" })
        .pipe(Effect.forkScoped);
      expect(yield* Queue.take(machine.signalled)).toEqual([unclear.pid, "SIGTERM"]);
      machine.unreadable.add(unclear.pid);
      yield* TestClock.adjust(Jobs.STOP_GRACE);
      expect((yield* Fiber.join(stoppingUnclear)).state).toBe("running");
      expect(yield* Queue.size(machine.signalled)).toBe(0);
      expect(yield* Queue.size(threads.sent)).toBe(0);

      machine.table.delete(slow.pid);
      yield* Deferred.succeed(machine.exits.get(slow.pid)!, undefined);
      expect((yield* Queue.take(threads.sent)).text).toBe(
        `Job ${slow.id} (\`train\`) was killed. Log: ${slow.logFile}`,
      );
      yield* exitWith(machine, unclear, 143);
      yield* Deferred.succeed(machine.exits.get(unclear.pid)!, undefined);
      expect((yield* Queue.take(threads.sent)).commandId).toBe(`job-exit:${unclear.id}`);
      expect(yield* Queue.size(threads.sent)).toBe(0);
    }).pipe(Effect.scoped, Effect.provide(layer)),
  );

  it.effect("a stop from the user wakes the thread with the exit code", () =>
    Effect.gen(function* () {
      const machine = yield* makeMachine;
      const threads = yield* makeThreads;
      const { jobs } = yield* startServer({
        directory: yield* tempDirectory,
        machine,
        threads: threads.layer,
      });
      const job = yield* jobs.start({ threadId, command: "train", cwd: "/work" });
      const stopping = yield* jobs
        .stop({ threadId, jobId: job.id, by: "user" })
        .pipe(Effect.forkScoped);
      expect(yield* Queue.take(machine.signalled)).toEqual([job.pid, "SIGTERM"]);
      yield* exitWith(machine, job, 143);
      yield* Deferred.succeed(machine.exits.get(job.pid)!, undefined);
      const stopped = yield* Fiber.join(stopping);
      expect(stopped).toMatchObject({ state: "exited", exitCode: 143, stoppedBy: "user" });
      expect(machine.signals).toEqual([[job.pid, "SIGTERM"]]);
      expect((yield* Queue.take(threads.sent)).text).toBe(
        `Job ${job.id} (\`train\`) exited with code 143 after the user stopped it. Log: ${job.logFile}`,
      );
    }).pipe(Effect.scoped, Effect.provide(layer)),
  );

  it.effect("tells the thread after a restart when the first message failed", () =>
    Effect.gen(function* () {
      const directory = yield* tempDirectory;
      const machine = yield* makeMachine;
      const failed = yield* Deferred.make<void>();
      const before = yield* Scope.make();
      const server = yield* startServer({
        directory,
        machine,
        threads: Layer.mock(ThreadManagementService.ThreadManagementService)({
          getThreadShell: (id) => Effect.succeed({ id, projectId, deletedAt: null } as never),
          sendToThread: () =>
            Deferred.succeed(failed, undefined).pipe(Effect.andThen(Effect.die("unavailable"))),
        }),
      }).pipe(Scope.provide(before));
      const job = yield* server.jobs.start({ threadId, command: "train", cwd: "/work" });
      yield* exitWith(machine, job, 0);
      yield* server.changed;
      yield* Deferred.await(failed);
      yield* Scope.close(before, Exit.void);

      const threads = yield* makeThreads;
      yield* startServer({ directory, machine, threads: threads.layer });
      expect((yield* Queue.take(threads.sent)).commandId).toBe(`job-exit:${job.id}`);
    }).pipe(Effect.scoped, Effect.provide(layer)),
  );
});

describe("JobHost", () => {
  const hostLayer = ProcessRunner.layer.pipe(Layer.provideMerge(layer));

  it.live("records the exit code and output of a short command", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.realPath(yield* tempDirectory);
      const cwd = path.join(root, "work");
      yield* fs.makeDirectory(cwd);
      const threads = yield* makeThreads;
      const host = yield* JobHost.make;
      const jobs = yield* Jobs.make({ directory: path.join(root, "jobs"), host }).pipe(
        Effect.provide(threads.layer),
      );

      const job = yield* jobs.start({ threadId, command: "pwd; echo out; exit 7", cwd });
      expect((yield* Queue.take(threads.sent)).text).toContain("exited with code 7.");
      expect(yield* fs.readFileString(job.logFile)).toBe(`${cwd}\nout\n`);
      // This process's identity reads the same way twice, as a restart reads a job's.
      const self = yield* host.identify(process.pid);
      expect(self).toEqual({ pgid: expect.any(Number), startTime: expect.any(Number) });
      expect(yield* host.identify(process.pid)).toEqual(self);
    }).pipe(Effect.scoped, Effect.provide(hostLayer)),
  );

  it.live("a server started later learns from the exits folder that a job ended", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.realPath(yield* tempDirectory);
      const directory = path.join(root, "jobs");
      const threads = yield* makeThreads;
      const host = yield* JobHost.make;
      const before = yield* Scope.make();
      const first = yield* Jobs.make({ directory, host }).pipe(
        Effect.provide(threads.layer),
        Scope.provide(before),
      );
      const job = yield* first.start({ threadId, command: "sleep 2; exit 4", cwd: root });
      // The first server stops watching; only the second one can see the exit.
      yield* Scope.close(before, Exit.void);

      const second = yield* Jobs.make({ directory, host }).pipe(Effect.provide(threads.layer));
      expect((yield* Queue.take(threads.sent)).text).toBe(
        `Job ${job.id} (\`sleep 2; exit 4\`) exited with code 4. Log: ${job.logFile}`,
      );
      expect((yield* second.listForThread(threadId))[0]).toMatchObject({
        state: "exited",
        exitCode: 4,
      });
    }).pipe(Effect.scoped, Effect.provide(hostLayer)),
  );
});
