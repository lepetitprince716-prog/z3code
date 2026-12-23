import { MessageId, ThreadId, type WorktreeSetupSnapshot } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import { resolveVisibleWorktreeSetup } from "./worktreeSetup.ts";

const at = (seconds: number) => DateTime.makeUnsafe(Date.UTC(2026, 0, 1, 0, 0, seconds));
const stage = (id: "checkout" | "setup-script" | "agent", status: "done" | "failed" = "done") => ({
  id,
  status,
  startedAt: "2026-01-01T00:00:01.000Z",
  endedAt: "2026-01-01T00:00:02.000Z",
  percent: null,
  detail: null,
  tail: [],
});
const done: WorktreeSetupSnapshot = {
  threadId: ThreadId.make("thread"),
  phase: "done",
  startedAt: "2026-01-01T00:00:01.000Z",
  endedAt: "2026-01-01T00:00:03.000Z",
  branch: null,
  baseRef: null,
  worktreePath: null,
  setupScript: null,
  stages: [stage("checkout"), stage("agent")],
  error: null,
  sequence: 3,
};
const visible = (
  live: WorktreeSetupSnapshot,
  run: { status: "starting" | "running" | "failed"; startedAt?: number; completedAt?: number },
) =>
  resolveVisibleWorktreeSetup({
    live,
    recorded: null,
    runs: [
      {
        status: run.status,
        userMessageId: MessageId.make("question"),
        requestedAt: at(0),
        startedAt: run.startedAt === undefined ? null : at(run.startedAt),
        completedAt: run.completedAt === undefined ? null : at(run.completedAt),
      },
    ],
    userMessages: [{ id: "question", createdAt: "2026-01-01T00:00:00.000Z" }],
  });

describe("resolveVisibleWorktreeSetup", () => {
  it("shows finished preparation until the agent has taken over", () => {
    expect(visible(done, { status: "starting" })).toBe(done);
    expect(visible(done, { status: "running", startedAt: 4 })).toBeNull();
  });

  it("goes away when the agent could not start, so only the failure is left", () => {
    expect(visible(done, { status: "failed", completedAt: 4 })).toBeNull();
  });

  it("keeps preparation that itself went wrong", () => {
    const scriptFailed = { ...done, stages: [stage("setup-script", "failed"), stage("agent")] };
    expect(visible(scriptFailed, { status: "failed", completedAt: 4 })).toBe(scriptFailed);
    expect(visible(scriptFailed, { status: "running", startedAt: 4 })).toBe(scriptFailed);
  });
});
