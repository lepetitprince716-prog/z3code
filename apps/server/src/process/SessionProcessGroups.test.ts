// @effect-diagnostics nodeBuiltinImport:off -- real processes stand in for a CLI and what it starts.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as SessionProcessGroups from "./SessionProcessGroups.ts";

const row = (
  pid: number,
  pgid: number,
  startTime: number,
  residentBytes: number | null = 1024,
) => ({
  pid,
  name: "agent",
  pgid,
  startTime,
  residentBytes,
});

const running = Effect.succeed(true);

function fakeTable(initial: ReadonlyArray<SessionProcessGroups.ProcessRow>) {
  let table: ReadonlyArray<SessionProcessGroups.ProcessRow> | undefined = initial;
  const signals: Array<readonly [number, NodeJS.Signals]> = [];
  const groups = SessionProcessGroups.makeSessionProcessGroups({
    readTable: () => Effect.sync(() => table),
    signal: (pid, signal) => {
      signals.push([pid, signal]);
      // A signalled process exits, as a well-behaved one does.
      table = table?.filter((entry) => entry.pid !== pid);
    },
    grace: 0,
  });
  return {
    groups,
    signals,
    set: (next: ReadonlyArray<SessionProcessGroups.ProcessRow> | undefined) => {
      table = next;
    },
  };
}

describe("session process groups", () => {
  it.effect("counts MCP subprocess groups in the session but never signals them", () =>
    Effect.gen(function* () {
      const fake = fakeTable([
        row(100, 100, 50),
        { ...row(102, 101, 52), parentInSession: 101 },
        { ...row(101, 101, 51), parentInSession: 100 },
        row(103, 103, 53),
        { ...row(104, 103, 54), parentInSession: 103 },
      ]);
      yield* fake.groups.record("thread", 100, running);
      const usage = (yield* fake.groups.usage(["thread"]))?.get("thread");
      assert.equal(usage?.processCount, 3);
      assert.equal(usage?.residentBytes, 3072);
      assert.deepEqual(
        usage?.processes.filter((row) => row.outsideGroup).map((row) => row.pid),
        [101, 102],
      );
      assert.isFalse(
        yield* fake.groups.stopChild(new Set(["thread"]), { pid: 102, startTime: 52 }),
      );
      yield* fake.groups.stop(yield* fake.groups.recorded("thread"));
      assert.deepEqual(fake.signals, [[100, "SIGTERM"]]);
    }),
  );

  it.effect("counts only the same live processes at both ends of a network sample", () =>
    Effect.gen(function* () {
      let table = [row(100, 100, 50), row(101, 100, 51), row(102, 102, 52)];
      const groups = SessionProcessGroups.makeSessionProcessGroups({
        readTable: () => Effect.succeed(table),
        signal: () => assert.fail("a sample should not signal anything"),
        readNetwork: (pids) =>
          Effect.sync(() => {
            assert.deepEqual(pids, [100, 101]);
            table = [row(100, 100, 50), row(101, 100, 80)];
            return ",bytes_in,bytes_out,\nagent.host.100,37,21,\ntool.101,17,12,\nother.102,404,200,\n";
          }),
      });
      yield* groups.record("thread", 100, running);
      assert.isNull(yield* groups.network(new Set(["elsewhere"])));
      assert.deepEqual(yield* groups.network(new Set(["thread"])), {
        bytesReceived: 37,
        bytesSent: 21,
      });
      assert.isNull(yield* groups.network(new Set()));
    }),
  );

  it.effect("stops the group it recorded and never a process that left it", () =>
    Effect.gen(function* () {
      const fake = fakeTable([
        row(100, 100, 50),
        row(101, 100, 51),
        // Started by the CLI with setsid or as a job: its own group.
        row(102, 102, 52),
        // An unrelated process in another group.
        row(7, 7, 1),
      ]);
      yield* fake.groups.record("session-a", 100, running);
      assert.deepEqual(
        yield* fake.groups.usage(["session-a"]),
        new Map([
          [
            "session-a",
            {
              processCount: 2,
              residentBytes: 2048,
              processes: [row(100, 100, 50), row(101, 100, 51)],
            },
          ],
        ]),
      );
      yield* fake.groups.stop(yield* fake.groups.recorded("session-a"));
      assert.deepEqual(fake.signals, [
        [100, "SIGTERM"],
        [101, "SIGTERM"],
      ]);
    }),
  );

  it.effect("signals nothing once the recorded pid belongs to another process", () =>
    Effect.gen(function* () {
      const fake = fakeTable([row(100, 100, 50), row(101, 100, 51)]);
      yield* fake.groups.record("session-a", 100, running);
      assert.equal((yield* fake.groups.usage(["session-a"]))?.get("session-a")?.processCount, 2);
      // Both exited and their pids came back as an unrelated group with later start times.
      fake.set([row(100, 100, 90), row(101, 100, 91)]);
      yield* fake.groups.stop(yield* fake.groups.recorded("session-a"));
      assert.deepEqual(yield* fake.groups.orphans(new Set()), []);
      assert.deepEqual(fake.signals, []);
    }),
  );

  it.effect("finds what a stopped session left in its group and stops only what was named", () =>
    Effect.gen(function* () {
      const fake = fakeTable([row(100, 100, 50), row(101, 100, 51), row(103, 100, 53)]);
      yield* fake.groups.record("session-a", 100, running);
      // Not live yet, as while it opens its session, but its CLI still runs.
      assert.deepEqual(yield* fake.groups.orphans(new Set()), []);
      const child = { pid: 101, startTime: 51, owner: "session-a" };
      assert.equal(yield* fake.groups.stopOrphans({ targets: [child], liveOwners: new Set() }), 0);
      // The CLI exited; two of its children are still the same processes in its group.
      fake.set([row(101, 100, 51), row(103, 100, 53), row(104, 104, 54)]);
      assert.deepEqual(yield* fake.groups.orphans(new Set(["session-a"])), []);
      assert.deepEqual(yield* fake.groups.orphans(new Set()), [
        child,
        { pid: 103, startTime: 53, owner: "session-a" },
      ]);
      assert.equal(
        yield* fake.groups.stopOrphans({
          targets: [{ ...child, startTime: 47 }],
          liveOwners: new Set(),
        }),
        0,
      );
      assert.equal(
        yield* fake.groups.stopOrphans({
          targets: [child, { ...child, pid: 104, startTime: 54 }],
          liveOwners: new Set(),
        }),
        1,
      );
      assert.deepEqual(fake.signals, [[101, "SIGTERM"]]);
    }),
  );

  it.effect("only stops a named child of the caller, never the leader or a detached job", () =>
    Effect.gen(function* () {
      const fake = fakeTable([
        row(100, 100, 50),
        row(101, 100, 51),
        row(102, 102, 52),
        row(200, 200, 40),
        row(201, 200, 42),
      ]);
      yield* fake.groups.record("a", 100, running);
      yield* fake.groups.record("b", 200, running);
      const owners = new Set(["a"]);
      for (const target of [
        row(100, 100, 50),
        row(102, 102, 52),
        row(201, 200, 42),
        row(101, 100, 49),
      ]) {
        assert.isFalse(yield* fake.groups.stopChild(owners, target));
      }
      assert.isTrue(yield* fake.groups.stopChild(owners, row(101, 100, 51)));
      assert.isTrue(yield* fake.groups.forceStop(owners));
      assert.deepEqual(fake.signals, [
        [101, "SIGTERM"],
        [100, "SIGKILL"],
      ]);
    }),
  );

  it.effect("escalates to SIGKILL for a process still the same after the grace period", () =>
    Effect.gen(function* () {
      let table: ReadonlyArray<SessionProcessGroups.ProcessRow> = [row(100, 100, 50)];
      const signals: Array<readonly [number, NodeJS.Signals]> = [];
      const groups = SessionProcessGroups.makeSessionProcessGroups({
        readTable: () => Effect.sync(() => table),
        signal: (pid, signal) => {
          signals.push([pid, signal]);
          if (signal === "SIGKILL") table = [];
        },
        grace: 0,
      });
      yield* groups.record("session-a", 100, running);
      yield* groups.stop(yield* groups.recorded("session-a"));
      assert.deepEqual(signals, [
        [100, "SIGTERM"],
        [100, "SIGKILL"],
      ]);
    }),
  );

  it.effect("does not escalate a signal to a reused child pid in the same group", () =>
    Effect.gen(function* () {
      let child = row(101, 100, 51);
      const signals: Array<readonly [number, NodeJS.Signals]> = [];
      const groups = SessionProcessGroups.makeSessionProcessGroups({
        readTable: () => Effect.sync(() => [row(100, 100, 50), child]),
        signal: (pid, signal) => {
          signals.push([pid, signal]);
          if (pid === 101) child = row(101, 100, 60);
        },
        grace: 0,
      });
      yield* groups.record("session-a", 100, running);
      yield* groups.stop(yield* groups.recorded("session-a"));
      assert.deepEqual(signals, [
        [100, "SIGTERM"],
        [101, "SIGTERM"],
        [100, "SIGKILL"],
      ]);
    }),
  );

  it.effect("stops only the groups taken before a session reopened under the same id", () =>
    Effect.gen(function* () {
      const fake = fakeTable([row(100, 100, 50), row(101, 100, 51)]);
      yield* fake.groups.record("session-a", 100, running);
      const closing = yield* fake.groups.recorded("session-a");
      // The session reopened under the same id before the stop began; its CLI leads a new group.
      fake.set([row(100, 100, 50), row(101, 100, 51), row(200, 200, 60)]);
      yield* fake.groups.record("session-a", 200, running);
      yield* fake.groups.stop(closing);
      assert.deepEqual(fake.signals, [
        [100, "SIGTERM"],
        [101, "SIGTERM"],
      ]);
      assert.equal((yield* fake.groups.usage(["session-a"]))?.get("session-a")?.processCount, 1);
    }),
  );

  it.effect(
    "records only a running pid that leads its own group, and reads nothing it cannot",
    () =>
      Effect.gen(function* () {
        const fake = fakeTable([row(100, 99, 50), row(99, 99, 49), row(300, 300, 70)]);
        yield* fake.groups.record("session-a", 100, running);
        // The spawned child was reaped, so pid 300 may already be another process.
        yield* fake.groups.record("session-a", 300, Effect.succeed(false));
        assert.deepEqual(yield* fake.groups.usage(["session-a"]), new Map());
        fake.set(undefined);
        assert.isUndefined(yield* fake.groups.usage(["session-a"]));
      }),
  );

  it("parses the process table that ps prints", () => {
    assert.deepEqual(
      SessionProcessGroups.parsePsTable(
        "  412   412   1 Ss 20480 Fri Dec 11 23:05:09 2026   agent\n  413   412   412 S 512 Fri Dec 11 23:05:10 2026 test worker\nbad line\n",
      ),
      [
        { pid: 412, pgid: 412, name: "agent", residentBytes: 20480 * 1024, startTime: 1797030309 },
        {
          pid: 413,
          pgid: 412,
          parentInSession: 412,
          name: "test worker",
          residentBytes: 512 * 1024,
          startTime: 1797030310,
        },
      ],
    );
  });

  // Every fixture process exits once its alive file is gone, so cleanup signals no pid by number.
  const fixtureScript = (aliveFile: string) => `
    const { spawn } = require("node:child_process");
    const fs = require("node:fs");
    const aliveFile = ${JSON.stringify(aliveFile)};
    const wait = "setInterval(() => { if (!require('node:fs').existsSync(" + JSON.stringify(aliveFile) + ")) process.exit(0); }, 100)";
    const child = spawn(process.execPath, ["-e", wait], { stdio: "ignore" });
    const detached = spawn(process.execPath, ["-e", wait], { stdio: "ignore", detached: true });
    detached.unref();
    process.stdout.write(JSON.stringify({ child: child.pid, detached: detached.pid }) + "\\n");
    setInterval(() => { if (!fs.existsSync(aliveFile)) process.exit(0); }, 100);
  `;

  const isAlive = (pid: number) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };

  const platform = HostProcess.Platform.defaultValue();

  it.live.skipIf(platform !== "darwin" && platform !== "linux")(
    "stops a real CLI and its child, and leaves the process that left its group running",
    () =>
      Effect.gen(function* () {
        const directory = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "process-groups-"));
        const aliveFile = NodePath.join(directory, "alive");
        NodeFS.writeFileSync(aliveFile, "");
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => NodeFS.rmSync(directory, { recursive: true, force: true })),
        );
        const leader = NodeChildProcess.spawn(process.execPath, ["-e", fixtureScript(aliveFile)], {
          detached: true,
          stdio: ["ignore", "pipe", "ignore"],
        });
        const leaderExited = new Promise<void>((resolve) => leader.once("exit", () => resolve()));
        const pids = yield* Effect.promise(
          () =>
            new Promise<{ readonly child: number; readonly detached: number }>((resolve) => {
              leader.stdout.setEncoding("utf8").once("data", (line: string) => {
                resolve(JSON.parse(line) as { child: number; detached: number });
              });
            }),
        );
        const groups = yield* SessionProcessGroups.SessionProcessGroups;
        yield* groups.record(
          "session-real",
          leader.pid!,
          Effect.sync(() => leader.exitCode === null && leader.signalCode === null),
        );
        const usage = (yield* groups.usage(["session-real"]))?.get("session-real");
        assert.equal(usage?.processCount, 2);
        assert.isTrue((usage?.residentBytes ?? 0) > 0);

        // stop returns after its grace period, by which time a process that took SIGTERM is gone.
        yield* groups.stop(yield* groups.recorded("session-real"));
        yield* Effect.promise(() => leaderExited);
        assert.isFalse(isAlive(pids.child));
        assert.isTrue(isAlive(pids.detached));
      }).pipe(
        Effect.provide(SessionProcessGroups.layer.pipe(Layer.provideMerge(NodeServices.layer))),
        Effect.scoped,
      ),
  );
});
