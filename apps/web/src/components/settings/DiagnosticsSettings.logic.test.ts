import {
  EnvironmentId,
  ThreadId,
  type ServerProcessDiagnosticsEntry,
  type ThreadProcessUsage,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import { describe, expect, it } from "vite-plus/test";

import {
  failureSummary,
  groupFailures,
  runningProcesses,
  threadsThatMayHoldProcesses,
} from "./DiagnosticsSettings.logic";

type ThreadProcess = ThreadProcessUsage["processes"][number];

const at = (minute: number) => DateTime.makeUnsafe(Date.UTC(2026, 0, 1, 12, minute));
const threadA = ThreadId.make("a");
const threadB = ThreadId.make("b");
const child = (input: Partial<ThreadProcess> & { pid: number }): ThreadProcess => ({
  startTime: 100 + input.pid,
  name: "node",
  residentBytes: 1_000,
  leader: false,
  canStop: true,
  ...input,
});
const usage = (
  threadId: ThreadId,
  processes: ReadonlyArray<ThreadProcess>,
): ThreadProcessUsage => ({
  threadId,
  state: "active",
  processes,
  processCount: processes.length,
  residentBytes: 0,
});
const monitored = (
  input: Partial<ServerProcessDiagnosticsEntry> & { pid: number },
): ServerProcessDiagnosticsEntry =>
  ({
    ppid: 1,
    startTimeMs: 5_000,
    pgid: Option.none(),
    status: "running",
    cpuPercent: 12,
    rssBytes: 2_000,
    elapsed: "1:00",
    command: "/usr/bin/zsh -l",
    depth: 0,
    childPids: [],
    ...input,
  }) as ServerProcessDiagnosticsEntry;

describe("runningProcesses", () => {
  it("lists the conversations' own processes when no monitor runs", () => {
    const list = runningProcesses(
      [
        usage(threadA, [
          child({
            pid: 10,
            name: "node-MainThread",
            leader: true,
            canStop: false,
            residentBytes: 900,
          }),
          child({ pid: 11, residentBytes: 5_000 }),
        ]),
      ],
      [],
    );
    expect(list.map((entry) => [entry.pid, entry.name, entry.threadId, entry.stop?.kind])).toEqual([
      [11, "node", threadA, "child"],
      [10, "node", threadA, "agent"],
    ]);
    expect(list.every((entry) => entry.cpuPercent === null)).toBe(true);
  });

  it("adds what the monitor knows without listing a process twice", () => {
    const list = runningProcesses(
      [usage(threadA, [child({ pid: 10, residentBytes: null })])],
      [monitored({ pid: 10, cpuPercent: 40 }), monitored({ pid: 20 })],
    );
    expect(list).toHaveLength(2);
    expect(list.find((entry) => entry.pid === 10)).toMatchObject({
      threadId: threadA,
      cpuPercent: 40,
      memoryBytes: 2_000,
      stop: { kind: "child" },
    });
    expect(list.find((entry) => entry.pid === 20)).toMatchObject({
      name: "zsh",
      threadId: null,
      stop: { kind: "signal", startTimeMs: 5_000 },
    });
  });

  it("counts a session that two threads share once", () => {
    const shared = child({ pid: 10 });
    expect(runningProcesses([usage(threadA, [shared]), usage(threadB, [shared])], [])).toHaveLength(
      1,
    );
  });

  it("offers no stop for a process that cannot be stopped", () => {
    const [entry] = runningProcesses([usage(threadA, [child({ pid: 10, canStop: false })])], []);
    expect(entry?.stop).toBeNull();
  });
});

describe("groupFailures", () => {
  const failure = (name: string, cause: string, minute: number) => ({
    name,
    cause,
    durationMs: 1,
    endedAt: at(minute),
    traceId: "t",
    spanId: "s",
  });

  const common = (name: string, cause: string, count: number, minute: number) => ({
    name,
    cause,
    count,
    lastSeenAt: at(minute),
    traceId: "t",
    spanId: "s",
  });

  it("leaves out the missing monitor's own failures", () => {
    const cause = "ResourceMonitorBinaryNotFound: Resource monitor binary was not found.";
    expect(
      groupFailures({
        commonFailures: [common("Monitor.run", cause, 30, 1)],
        latestFailures: [failure("Monitor.run", cause, 1)],
      }),
    ).toEqual([]);
  });

  it("merges causes that differ only in their stack, newest first", () => {
    const groups = groupFailures({
      commonFailures: [
        common("git.fetch", "GitError: No remote\n  at a", 3, 1),
        common("git.fetch", "GitError: No remote\n  at b", 2, 5),
      ],
      latestFailures: [
        failure("git.fetch", "GitError: No remote\n  at a", 1),
        failure("ws.open", "Socket closed", 9),
      ],
    });
    expect(groups.map(({ summary, count }) => [summary, count])).toEqual([
      ["Socket closed", 1],
      ["No remote", 5],
    ]);
    expect(groups[1]?.lastSeenAt).toEqual(at(5));
  });

  it("shows a failure once when the operations around it failed with it", () => {
    const groups = groupFailures({
      commonFailures: [
        common("rpc.session", "Not connected", 4, 3),
        common("registry.run", "Not connected", 6, 3),
      ],
      latestFailures: [],
    });
    expect(groups.map(({ operation, count }) => [operation, count])).toEqual([["registry.run", 6]]);
  });
});

describe("failureSummary", () => {
  it("keeps the sentence and drops the class name and the stack", () => {
    expect(failureSummary("GitCommandError: fatal: not a repository\n    at run (x.ts:1)")).toBe(
      "fatal: not a repository",
    );
    expect(failureSummary("TimeoutError")).toBe("TimeoutError");
  });
});

describe("threadsThatMayHoldProcesses", () => {
  const here = EnvironmentId.make("here");

  const shell = (environmentId: EnvironmentId, index: number) => ({
    environmentId,
    id: ThreadId.make(`t${index}`),
    title: `Thread ${index}`,
    archivedAt: null,
    deletedAt: null,
    latestRun: { status: "completed" } as never,
    runtime: { status: index === 0 ? "running" : "idle" } as never,
    updatedAt: `2026-01-01T00:${String(index).padStart(2, "0")}:00.000Z`,
  });

  it("asks active threads first and never more than sixteen", () => {
    const picked = threadsThatMayHoldProcesses(
      [
        ...Array.from({ length: 20 }, (_, index) => shell(here, index)),
        shell(EnvironmentId.make("other"), 99),
        { ...shell(here, 98), latestRun: null },
      ],
      here,
    );
    expect(picked).toHaveLength(16);
    expect(picked.slice(0, 2).map((entry) => entry.id)).toEqual(["t0", "t19"]);
  });
});
