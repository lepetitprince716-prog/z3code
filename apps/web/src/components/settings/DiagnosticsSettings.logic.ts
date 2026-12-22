import {
  type EnvironmentThreadShell,
  threadRuntimeIsActive,
} from "@t3tools/client-runtime/state/shell";
import type {
  EnvironmentId,
  ServerProcessDiagnosticsEntry,
  ServerTraceDiagnosticsResult,
  ThreadId,
  ThreadProcessUsage,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";

export function formatDiagnosticsDuration(value: number): string {
  const milliseconds = Math.round(value);
  if (milliseconds < 1_000) return `${milliseconds} ms`;
  return `${(value / 1_000).toFixed(value >= 10_000 ? 1 : 2).replace(/\.0+$/, "")} s`;
}

export function formatProcessName(command: string): string {
  const firstToken = command.trim().split(/\s+/)[0];
  if (!firstToken) return command;
  const normalized = firstToken.replace(/^['"]|['"]$/g, "");
  const segments = normalized.split(/[\\/]/).filter(Boolean);
  return segments.at(-1) ?? normalized;
}

export function shortenTraceId(traceId: string): string {
  if (traceId.length <= 32) return traceId;
  return `${traceId.slice(0, 18)}…${traceId.slice(-10)}`;
}

/** Each thread is one request, so only those that can still hold an agent process are asked. */
const PROCESS_THREAD_LIMIT = 16;

type ProcessThread = Pick<
  EnvironmentThreadShell,
  | "archivedAt"
  | "deletedAt"
  | "environmentId"
  | "id"
  | "latestRun"
  | "runtime"
  | "title"
  | "updatedAt"
>;

export function threadsThatMayHoldProcesses<Shell extends ProcessThread>(
  shells: ReadonlyArray<Shell>,
  environmentId: EnvironmentId | null,
): ReadonlyArray<Shell> {
  return shells
    .filter(
      (shell) =>
        shell.environmentId === environmentId &&
        shell.deletedAt === null &&
        shell.archivedAt === null &&
        shell.latestRun !== null,
    )
    .toSorted(
      (a, b) =>
        Number(threadRuntimeIsActive(b.runtime)) - Number(threadRuntimeIsActive(a.runtime)) ||
        b.updatedAt.localeCompare(a.updatedAt),
    )
    .slice(0, PROCESS_THREAD_LIMIT);
}

export type ProcessStop =
  /** The agent itself: every process of the conversation ends with it. */
  | { readonly kind: "agent"; readonly threadId: ThreadId }
  | {
      readonly kind: "child";
      readonly threadId: ThreadId;
      readonly pid: number;
      readonly startTime: number;
    }
  | { readonly kind: "signal"; readonly pid: number; readonly startTimeMs: number };

export interface RunningProcess {
  readonly key: string;
  readonly pid: number;
  readonly name: string;
  readonly command: string | null;
  readonly threadId: ThreadId | null;
  readonly memoryBytes: number | null;
  readonly cpuPercent: number | null;
  readonly stop: ProcessStop | null;
}

/**
 * Every process z3code runs, largest first. The conversations' own process groups are always
 * readable; the monitor adds terminals and CPU use where it is installed.
 */
export function runningProcesses(
  usages: ReadonlyArray<ThreadProcessUsage>,
  monitored: ReadonlyArray<ServerProcessDiagnosticsEntry>,
): ReadonlyArray<RunningProcess> {
  const byPid = new Map<number, RunningProcess>();
  for (const entry of monitored) {
    byPid.set(entry.pid, {
      key: `${entry.pid}:${entry.startTimeMs}`,
      pid: entry.pid,
      name: formatProcessName(entry.command),
      command: entry.command,
      threadId: null,
      memoryBytes: entry.rssBytes,
      cpuPercent: entry.cpuPercent,
      stop: { kind: "signal", pid: entry.pid, startTimeMs: entry.startTimeMs },
    });
  }
  for (const usage of usages) {
    for (const process of usage.processes) {
      const seen = byPid.get(process.pid);
      // Threads that share a session report the same processes.
      if (seen !== undefined && seen.threadId !== null) continue;
      byPid.set(process.pid, {
        key: seen?.key ?? `${process.pid}:${process.startTime}`,
        pid: process.pid,
        // Linux reports the main thread's name, which Node.js sets to this.
        name: process.name.replace(/-MainThread$/, ""),
        command: seen?.command ?? null,
        threadId: usage.threadId,
        memoryBytes: process.residentBytes ?? seen?.memoryBytes ?? null,
        cpuPercent: seen?.cpuPercent ?? null,
        stop: process.leader
          ? { kind: "agent", threadId: usage.threadId }
          : process.canStop
            ? {
                kind: "child",
                threadId: usage.threadId,
                pid: process.pid,
                startTime: process.startTime,
              }
            : (seen?.stop ?? null),
      });
    }
  }
  return [...byPid.values()].toSorted(
    (a, b) => (b.memoryBytes ?? 0) - (a.memoryBytes ?? 0) || a.pid - b.pid,
  );
}

export interface FailureGroup {
  readonly key: string;
  readonly summary: string;
  readonly operation: string;
  readonly cause: string;
  readonly count: number;
  readonly lastSeenAt: DateTime.Utc;
}

/** A missing monitor fails every read of itself; the page says so once instead. */
const MONITOR_FAILURE = /^(?:ResourceMonitor|NativeTelemetry)\w*:/;

/** The sentence of an error, without its class name, its stack or the causes below it. */
export function failureSummary(cause: string): string {
  const firstLine = cause.trim().split(/\r?\n/)[0]!.trim();
  return firstLine.replace(/^[A-Z]\w*(?:Error|Failed|Exception)?:\s+(?=\S)/, "");
}

/** Failures by reason, newest first. */
export function groupFailures(
  data: Pick<ServerTraceDiagnosticsResult, "commonFailures" | "latestFailures">,
): ReadonlyArray<FailureGroup> {
  const groups = new Map<string, FailureGroup>();
  const add = (
    failure: { readonly name: string; readonly cause: string },
    count: number,
    lastSeenAt: DateTime.Utc,
  ) => {
    if (MONITOR_FAILURE.test(failure.cause)) return;
    const summary = failureSummary(failure.cause);
    const key = `${failure.name}\n${summary}`;
    const previous = groups.get(key);
    groups.set(key, {
      key,
      summary,
      operation: failure.name,
      cause: previous?.cause ?? failure.cause,
      count: (previous?.count ?? 0) + count,
      lastSeenAt:
        previous !== undefined && DateTime.Order(previous.lastSeenAt, lastSeenAt) > 0
          ? previous.lastSeenAt
          : lastSeenAt,
    });
  };
  for (const failure of data.commonFailures) add(failure, failure.count, failure.lastSeenAt);
  // The common failures already count these; only a rarer one is new.
  const counted = new Set(groups.keys());
  for (const failure of data.latestFailures) {
    if (counted.has(`${failure.name}\n${failureSummary(failure.cause)}`)) continue;
    add(failure, 1, failure.endedAt);
  }
  // One failure fails every operation around it, so the same reason is one row: the busiest one.
  const bySummary = new Map<string, FailureGroup>();
  for (const group of groups.values()) {
    const previous = bySummary.get(group.summary);
    if (previous === undefined || group.count > previous.count) {
      bySummary.set(group.summary, group);
    }
  }
  return [...bySummary.values()].toSorted((a, b) => DateTime.Order(b.lastSeenAt, a.lastSeenAt));
}
