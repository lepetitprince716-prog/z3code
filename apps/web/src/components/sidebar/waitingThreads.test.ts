import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { RunId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { makeThreadFixture } from "../../test-fixtures";
import { nextWaitingThread, resolveWaitingThreads } from "./waitingThreads";

const NOW = "2026-06-20T12:00:00.000Z";
const at = (minute: number) => `2026-06-20T11:${String(minute).padStart(2, "0")}:00.000Z`;
const thread = (id: string, overrides: Partial<EnvironmentThreadShell>) =>
  ({
    ...makeThreadFixture({ id: ThreadId.make(id) }),
    ...overrides,
  }) as EnvironmentThreadShell;
const waitingIds = (threads: EnvironmentThreadShell[], delegated: string[] = []) =>
  resolveWaitingThreads(threads, { delegatedUnderParent: new Set(delegated), now: NOW }).map(
    (ref) => ref.threadId,
  );

describe("waiting threads", () => {
  it("lists approvals, questions and plans, the longest waiting first", () => {
    expect(
      waitingIds([
        thread("question", { hasPendingUserInput: true, latestUserMessageAt: at(30) }),
        thread("idle", { latestUserMessageAt: at(1) }),
        thread("approval", { hasPendingApprovals: true, latestUserMessageAt: at(10) }),
        thread("plan", {
          interactionMode: "plan",
          hasActionableProposedPlan: true,
          latestUserMessageAt: at(20),
          latestRun: {
            runId: RunId.make("planned"),
            assistantMessageId: null,
            status: "completed",
            requestedAt: at(20),
            startedAt: at(20),
            completedAt: at(21),
          },
        }),
      ]),
    ).toEqual(["approval", "plan", "question"]);
  });

  it("leaves out threads the list keeps out of sight", () => {
    const asks = { hasPendingApprovals: true } as const;
    const delegated = thread("delegated", asks);
    expect(
      waitingIds(
        [
          thread("archived", { ...asks, archivedAt: at(1) }),
          thread("settled", { ...asks, settledOverride: "settled" }),
          delegated,
          thread("shown", asks),
        ],
        [`${delegated.environmentId}:${delegated.id}`],
      ),
    ).toEqual(["shown"]);
  });

  it("goes round the waiting threads and stops when only the open one waits", () => {
    const { environmentId } = makeThreadFixture();
    const [one, two, other] = ["one", "two", "other"].map((id) =>
      scopeThreadRef(environmentId, ThreadId.make(id)),
    );
    expect(nextWaitingThread([one!, two!], other!)).toEqual(one);
    expect(nextWaitingThread([one!, two!], null)).toEqual(one);
    expect(nextWaitingThread([one!, two!], one!)).toEqual(two);
    expect(nextWaitingThread([one!, two!], two!)).toEqual(one);
    expect(nextWaitingThread([one!], one!)).toBeNull();
    expect(nextWaitingThread([], one!)).toBeNull();
  });
});
