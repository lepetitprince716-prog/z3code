// @effect-diagnostics nodeBuiltinImport:off -- /proc is read synchronously, as the ACP process controller does.
import * as NodeFS from "node:fs";

import type { ProcessIdentity, ProcessTreeNetwork } from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Semaphore from "effect/Semaphore";

import * as ProcessRunner from "../processRunner.ts";

export interface ProcessRow {
  readonly pid: number;
  readonly name: string;
  readonly pgid: number;
  readonly parentInSession?: number;
  readonly outsideGroup?: true;
  /** Comparable only with rows from the same reader: clock ticks since boot on Linux, epoch seconds on macOS. */
  readonly startTime: number;
  readonly residentBytes: number | null;
}

/** Undefined where this platform's process table cannot be read. */
export type ReadProcessTable = (options: {
  readonly memory: boolean;
}) => Effect.Effect<ReadonlyArray<ProcessRow> | undefined>;

export interface GroupUsage {
  readonly processes: ReadonlyArray<ProcessRow>;
  readonly processCount: number;
  readonly residentBytes: number | null;
}

export interface GroupOrphan extends ProcessIdentity {
  readonly owner: string;
}

export interface RecordedGroup {
  readonly owner: string;
  readonly pgid: number;
  readonly leaderStartTime: number;
}

export interface SessionProcessGroupsShape {
  /**
   * Records the group a session's CLI leads, right after it was spawned as a group leader.
   * `isRunning` reports whether the spawned child is still unreaped, so its pid is still its own.
   */
  readonly record: (
    owner: string,
    pid: number,
    isRunning: Effect.Effect<boolean>,
  ) => Effect.Effect<void>;
  /** The groups recorded for an owner so far, to stop later without a reopened session's. */
  readonly recorded: (owner: string) => Effect.Effect<ReadonlyArray<RecordedGroup>>;
  /**
   * Process count and memory of each owner that has a live recorded group; undefined where the
   * process table cannot be read.
   */
  readonly usage: (
    owners: ReadonlyArray<string>,
  ) => Effect.Effect<ReadonlyMap<string, GroupUsage> | undefined>;
  readonly network: (owners: ReadonlySet<string>) => Effect.Effect<ProcessTreeNetwork | null>;
  /** Stops what is left in these groups. */
  readonly stop: (groups: ReadonlyArray<RecordedGroup>) => Effect.Effect<void>;
  readonly stopChild: (
    owners: ReadonlySet<string>,
    target: ProcessIdentity,
  ) => Effect.Effect<boolean>;
  readonly forceStop: (owners: ReadonlySet<string>) => Effect.Effect<boolean>;
  /** Processes left in groups whose leader exited and whose owner is no longer live. */
  readonly orphans: (liveOwners: ReadonlySet<string>) => Effect.Effect<ReadonlyArray<GroupOrphan>>;
  /** Stops the named orphans that are still the processes they were; succeeds with how many. */
  readonly stopOrphans: (input: {
    readonly targets: ReadonlyArray<GroupOrphan>;
    readonly liveOwners: ReadonlySet<string>;
  }) => Effect.Effect<number>;
}

export const SessionProcessGroups = Context.Reference<SessionProcessGroupsShape>(
  "t3/process/SessionProcessGroups",
  {
    defaultValue: () => ({
      record: () => Effect.void,
      recorded: () => Effect.succeed([]),
      usage: () => Effect.undefined,
      network: () => Effect.succeed(null),
      stop: () => Effect.void,
      stopChild: () => Effect.succeed(false),
      forceStop: () => Effect.succeed(false),
      orphans: () => Effect.succeed([]),
      stopOrphans: () => Effect.succeed(0),
    }),
  },
);

interface Group extends RecordedGroup {
  /** Members by pid and start time, as last observed. */
  members: ReadonlyMap<number, number>;
}

const leaderLives = (group: Group, members: ReadonlyArray<ProcessRow>) =>
  members.some((row) => row.pid === group.pgid && row.startTime === group.leaderStartTime);

const STOP_GRACE = Duration.seconds(2);

// A group is ours while its leader or an observed member is still the same process (pid, start
// time) in it; a group id is not reused while any member lives. Members start no earlier than
// the leader, and a process that left the group is never one.
function observe(group: Group, table: ReadonlyArray<ProcessRow>): ReadonlyArray<ProcessRow> {
  const byPid = new Map(table.map((row) => [row.pid, row] as const));
  const verified = [[group.pgid, group.leaderStartTime] as const, ...group.members].some(
    ([pid, startTime]) => {
      const row = byPid.get(pid);
      return row !== undefined && row.startTime === startTime && row.pgid === group.pgid;
    },
  );
  if (!verified) return [];
  return table.filter((row) => row.pgid === group.pgid && row.startTime >= group.leaderStartTime);
}

// Codex gives each stdio MCP server its own process group. Include it in the
// readout while it still descends from the session, never in the signal set.
function descendantsForSampling(table: ReadonlyArray<ProcessRow>) {
  const children = new Map<number, ProcessRow[]>();
  for (const row of table) {
    if (row.parentInSession === undefined) continue;
    const siblings = children.get(row.parentInSession) ?? [];
    siblings.push(row);
    children.set(row.parentInSession, siblings);
  }
  return (members: ReadonlyArray<ProcessRow>) => {
    const result = [...members];
    const seen = new Set(members.map((row) => row.pid));
    for (const parent of result) {
      for (const child of children.get(parent.pid) ?? []) {
        if (child.startTime < parent.startTime || seen.has(child.pid)) continue;
        seen.add(child.pid);
        result.push({ ...child, outsideGroup: true });
      }
    }
    return result;
  };
}

export function makeSessionProcessGroups(input: {
  readonly readTable: ReadProcessTable;
  readonly readNetwork?: (pids: ReadonlyArray<number>) => Effect.Effect<string | undefined>;
  readonly signal: (pid: number, signal: NodeJS.Signals) => void;
  /** How long a stopped process has between SIGTERM and SIGKILL. */
  readonly grace?: Duration.Input;
}): SessionProcessGroupsShape {
  const grace = input.grace ?? STOP_GRACE;
  let groups: ReadonlyArray<Group> = [];
  // One reader at a time, so each observation is newer than the ones recorded before it.
  const reading = Semaphore.makeUnsafe(1);

  /** Reads the table once, refreshes every group's members and forgets groups that are gone. */
  const refresh = (mode: "control" | "memory" | "network") =>
    reading.withPermits(1)(
      Effect.gen(function* () {
        const table = yield* input.readTable({ memory: mode === "memory" });
        if (table === undefined) return undefined;
        const sample = mode === "control" ? undefined : descendantsForSampling(table);
        const live = new Map<Group, ReadonlyArray<ProcessRow>>();
        for (const group of groups) {
          const members = observe(group, table);
          if (members.length === 0) continue;
          group.members = new Map(members.map((row) => [row.pid, row.startTime] as const));
          live.set(group, sample ? sample(members) : members);
        }
        groups = [...live.keys()];
        return live;
      }),
    );

  // A process that exited since the read is no longer there to signal.
  const signalAll = (pids: Iterable<number>, signal: NodeJS.Signals) => {
    for (const pid of pids) {
      try {
        input.signal(pid, signal);
      } catch {}
    }
  };

  /**
   * Signals the chosen members of the selected groups. Each pass reads the table again, so a
   * process is signalled only while it is still the same one, and SIGKILL goes only to what got
   * SIGTERM.
   */
  const signalMembers = Effect.fn("SessionProcessGroups.signalMembers")(function* (
    selected: ReadonlySet<RecordedGroup>,
    choose: (group: Group, members: ReadonlyArray<ProcessRow>) => ReadonlyArray<ProcessRow>,
  ) {
    if (selected.size === 0) return 0;
    let signalled = new Map<number, number>();
    for (const signal of ["SIGTERM", "SIGKILL"] as const) {
      if (signal === "SIGKILL") {
        if (signalled.size === 0) break;
        yield* Effect.sleep(grace);
      }
      const live = yield* refresh("control");
      if (live === undefined) break;
      const targets = new Map<number, number>();
      for (const [group, members] of live) {
        if (!selected.has(group)) continue;
        for (const row of choose(group, members)) {
          if (signal === "SIGTERM" || signalled.get(row.pid) === row.startTime) {
            targets.set(row.pid, row.startTime);
          }
        }
      }
      signalAll(targets.keys(), signal);
      if (signal === "SIGTERM") signalled = targets;
    }
    return signalled.size;
  });

  const record = Effect.fn("SessionProcessGroups.record")(function* (
    owner: string,
    pid: number,
    isRunning: Effect.Effect<boolean>,
  ) {
    const table = yield* input.readTable({ memory: false });
    const leader = table?.find((row) => row.pid === pid);
    // A leader that already exited, or that leads no group of its own, is never recorded.
    if (leader === undefined || leader.pgid !== pid || !(yield* isRunning)) return;
    yield* reading.withPermits(1)(
      Effect.sync(() => {
        groups = [
          ...groups,
          { owner, pgid: pid, leaderStartTime: leader.startTime, members: new Map() },
        ];
      }),
    );
  });

  const usage = Effect.fn("SessionProcessGroups.usage")(function* (owners: ReadonlyArray<string>) {
    if (owners.length === 0) return new Map<string, GroupUsage>();
    const live = yield* refresh("memory");
    if (live === undefined) return undefined;
    const wanted = new Set(owners);
    const usage = new Map<string, GroupUsage>();
    for (const [group, members] of live) {
      if (!wanted.has(group.owner)) continue;
      const current = usage.get(group.owner) ?? {
        processCount: 0,
        residentBytes: 0,
        processes: [],
      };
      let residentBytes = current.residentBytes;
      for (const row of members) {
        residentBytes =
          residentBytes === null || row.residentBytes === null
            ? null
            : residentBytes + row.residentBytes;
      }
      usage.set(group.owner, {
        processes: [...current.processes, ...members],
        processCount: current.processCount + members.length,
        residentBytes,
      });
    }
    return usage;
  });

  return {
    record,
    recorded: (owner) => {
      const started = groups.filter((group) => group.owner === owner);
      // Remember the children before closing the CLI: by the next read the leader may be gone.
      return started.length === 0
        ? Effect.succeed(started)
        : refresh("control").pipe(Effect.as(started));
    },
    usage,
    network: Effect.fn("SessionProcessGroups.network")(function* (owners: ReadonlySet<string>) {
      if (!input.readNetwork || owners.size === 0) return null;
      const current = (live: ReadonlyMap<RecordedGroup, ReadonlyArray<ProcessRow>>) =>
        new Map(
          [...live].flatMap(([group, rows]) =>
            owners.has(group.owner) ? rows.map((row) => [row.pid, row.startTime] as const) : [],
          ),
        );
      const before = yield* refresh("network");
      if (!before) return null;
      const targets = current(before);
      if (targets.size === 0) return null;
      const output = yield* input.readNetwork([...targets.keys()]);
      if (!output) return null;
      const after = yield* refresh("network");
      if (!after) return null;
      const live = current(after);
      let found = false;
      let bytesSent = 0;
      let bytesReceived = 0;
      for (const line of output.split("\n")) {
        const fields = /\.(\d+),(\d+),(\d+),?\s*$/.exec(line);
        if (!fields) continue;
        const pid = Number(fields[1]);
        if (!targets.has(pid) || targets.get(pid) !== live.get(pid)) continue;
        found = true;
        bytesReceived += Number(fields[2]);
        bytesSent += Number(fields[3]);
      }
      return found ? { bytesSent, bytesReceived } : null;
    }),
    stop: (stopped) => signalMembers(new Set(stopped), (_, members) => members).pipe(Effect.asVoid),
    stopChild: (owners, target) =>
      signalMembers(new Set(groups.filter((group) => owners.has(group.owner))), (group, members) =>
        members.filter(
          (row) =>
            row.pid !== group.pgid && row.pid === target.pid && row.startTime === target.startTime,
        ),
      ).pipe(Effect.map((count) => count > 0)),
    forceStop: Effect.fn("SessionProcessGroups.forceStop")(function* (owners: ReadonlySet<string>) {
      if (owners.size === 0) return false;
      const live = yield* refresh("control");
      if (live === undefined) return false;
      const targets = [...live].flatMap(([group, members]) =>
        owners.has(group.owner) ? members.map((row) => row.pid) : [],
      );
      signalAll(targets, "SIGKILL");
      return targets.length > 0;
    }),
    // A group whose leader still runs belongs to a CLI that may still be opening its session.
    orphans: (liveOwners) =>
      refresh("control").pipe(
        Effect.map((live) =>
          live === undefined
            ? []
            : [...live].flatMap(([group, members]) =>
                liveOwners.has(group.owner) || leaderLives(group, members)
                  ? []
                  : members.map((row) => ({
                      pid: row.pid,
                      startTime: row.startTime,
                      owner: group.owner,
                    })),
              ),
        ),
      ),
    stopOrphans: ({ targets, liveOwners }) => {
      const named = new Map(targets.map((target) => [target.pid, target]));
      return signalMembers(
        new Set(groups.filter((group) => !liveOwners.has(group.owner))),
        (group, members) =>
          leaderLives(group, members)
            ? []
            : members.filter((row) => {
                const target = named.get(row.pid);
                return target?.owner === group.owner && target.startTime === row.startTime;
              }),
      );
    },
  };
}

// After comm: state, ppid, pgrp, session, … starttime (field 22), and rss in pages (field 24).
function readLinuxRow(pid: number, memory: boolean): ProcessRow | undefined {
  try {
    const stat = NodeFS.readFileSync(`/proc/${pid}/stat`, "utf8");
    const fields = stat
      .slice(stat.lastIndexOf(")") + 2)
      .trim()
      .split(/\s+/);
    const pgid = Number(fields[2]);
    const startTime = Number(fields[19]);
    if (fields[0] === "Z" || !Number.isSafeInteger(pgid) || !Number.isSafeInteger(startTime)) {
      return undefined;
    }
    let residentBytes: number | null = null;
    if (memory) {
      const kib = /^VmRSS:\s+(\d+) kB$/m.exec(
        NodeFS.readFileSync(`/proc/${pid}/status`, "utf8"),
      )?.[1];
      residentBytes = kib === undefined ? 0 : Number(kib) * 1024;
    }
    return {
      pid,
      pgid,
      ...(Number(fields[3]) !== pid && { parentInSession: Number(fields[1]) }),
      startTime,
      residentBytes,
      name: stat.slice(stat.indexOf("(") + 1, stat.lastIndexOf(")")),
    };
  } catch {
    return undefined;
  }
}

const readLinuxTable: ReadProcessTable = ({ memory }) =>
  Effect.sync(() =>
    // By name only: withFileTypes lstats entries, which throws when a process exits mid-scan.
    NodeFS.readdirSync("/proc").flatMap((entry) => {
      if (!/^[1-9][0-9]*$/.test(entry)) return [];
      const row = readLinuxRow(Number(entry), memory);
      return row === undefined ? [] : [row];
    }),
  ).pipe(Effect.orElseSucceed(() => undefined));

/** lstart has one-second resolution. ucomm gives the program name without command arguments. */
export function parsePsTable(output: string): ReadonlyArray<ProcessRow> {
  return output.split("\n").flatMap((line) => {
    const [pid, pgid, ppid, state, rss, ...fields] = line.trim().split(/\s+/);
    const start = DateTime.make(`${fields.slice(0, 5).join(" ")} GMT`);
    const row = {
      name: fields.slice(5).join(" "),
      pid: Number(pid),
      pgid: Number(pgid),
      ...(state && !state.includes("s") && { parentInSession: Number(ppid) }),
      residentBytes: Number(rss) * 1024,
    };
    return Option.isNone(start) ||
      !Number.isSafeInteger(row.pid) ||
      row.pid <= 0 ||
      !Number.isSafeInteger(row.pgid) ||
      !Number.isSafeInteger(row.residentBytes)
      ? []
      : [{ ...row, startTime: DateTime.toEpochSeconds(start.value) }];
  });
}

const makeLayer = Effect.gen(function* () {
  const platform = yield* HostProcess.Platform;
  const signal = (pid: number, name: NodeJS.Signals) => process.kill(pid, name);
  if (platform === "linux") return makeSessionProcessGroups({ readTable: readLinuxTable, signal });
  if (platform !== "darwin") return SessionProcessGroups.defaultValue();
  const runner = yield* ProcessRunner.ProcessRunner;
  const readTable: ReadProcessTable = () =>
    runner
      .run({
        command: "ps",
        args: ["-A", "-o", "pid=,pgid=,ppid=,stat=,rss=,lstart=,ucomm="],
        env: { LC_ALL: "C", TZ: "UTC0" },
        timeout: "5 seconds",
      })
      .pipe(
        Effect.map((result) => (result.code === 0 ? parsePsTable(result.stdout) : undefined)),
        Effect.orElseSucceed(() => undefined),
      );
  return makeSessionProcessGroups({
    readTable,
    signal,
    readNetwork: (pids) =>
      runner
        .run({
          command: "/usr/bin/nettop",
          args: [
            "-n",
            "-P",
            "-L",
            "1",
            "-x",
            "-J",
            "bytes_in,bytes_out",
            ...pids.flatMap((pid) => ["-p", String(pid)]),
          ],
          timeout: "5 seconds",
        })
        .pipe(
          Effect.map((result) =>
            result.code === 0 && !result.stdoutTruncated ? result.stdout : undefined,
          ),
          Effect.orElseSucceed(() => undefined),
        ),
  });
});

export const layer = Layer.effect(SessionProcessGroups, makeLayer).pipe(
  Layer.provide(ProcessRunner.layer),
);
