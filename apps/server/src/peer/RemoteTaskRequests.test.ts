import { assert, it } from "@effect/vitest";
import type {
  OrchestrationV2Subagent,
  OrchestratorMcpOpenRequest,
  ThreadId,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";

import * as RemoteTaskRequests from "./RemoteTaskRequests.ts";

it.effect("tasks that share a thread there each see only their own run's requests", () =>
  Effect.gen(function* () {
    const task = (id: string, runId: string, threadId = "there") =>
      ({
        id,
        threadId: "parent",
        remoteChild: { environmentId: "box", threadId, runId, label: "Box" },
      }) as unknown as OrchestrationV2Subagent;
    const first = task("first", "run-1");
    const followUp = task("follow-up", "run-2");
    const elsewhere = task("elsewhere", "run-3", "another-thread");
    const { ownRequests } = RemoteTaskRequests.make({
      dispatch: () => Effect.die("Reading requests sends nothing."),
      getThreadRecords: (threadId: ThreadId) =>
        Effect.succeed({ thread: { id: threadId }, subagents: [first, followUp, elsewhere] }),
    } as unknown as Parameters<typeof RemoteTaskRequests.make>[0]);
    const request = (requestId: string, runId: string | null) =>
      ({ requestId, runId, kind: "user_input", blocking: true }) as OrchestratorMcpOpenRequest;
    // `run-4` is a wake the first task's run caused, which no task here has recorded.
    const requests = [
      request("a", "run-1"),
      request("b", "run-2"),
      request("c", "run-4"),
      request("d", null),
    ];
    const ids = (own: ReadonlyArray<OrchestratorMcpOpenRequest>) =>
      own.map(({ requestId }): string => requestId);

    assert.deepEqual(ids(yield* ownRequests(first, requests)), ["a", "c", "d"]);
    assert.deepEqual(ids(yield* ownRequests(followUp, requests)), ["b", "c", "d"]);
  }),
);
