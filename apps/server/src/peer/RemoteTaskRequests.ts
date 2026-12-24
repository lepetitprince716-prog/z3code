import {
  CommandId,
  MessageId,
  type NodeId,
  type OrchestrationV2RemoteTaskChild,
  type OrchestrationV2Subagent,
  type OrchestrationV2ThreadProjection,
  type OrchestratorMcpDelegateTaskResult,
  type OrchestratorMcpOpenRequest,
  ProviderRequestKind,
  type RuntimeRequestId,
  type ThreadId,
} from "@t3tools/contracts";
import { reportLabel } from "@t3tools/provider-core/server/notification";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import type * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";

type Threads = ThreadManagement.ThreadManagementService["Service"];

const isApprovalKind = Schema.is(ProviderRequestKind);

/** What `threadId` waits on here, as told to a linked environment that asks. */
export const openRequestsOf = Effect.fn("RemoteTaskRequests.openRequestsOf")(function* (
  threads: Pick<Threads, "getThreadRecords">,
  threadId: ThreadId,
  requests: OrchestrationV2ThreadProjection["runtimeRequests"],
) {
  const open = requests
    .filter(
      (request) =>
        request.status === "pending" && request.responseCapability.type !== "not_resumable",
    )
    .toSorted(
      (left, right) =>
        DateTime.toEpochMillis(left.createdAt) - DateTime.toEpochMillis(right.createdAt),
    );
  if (open.length === 0) return [];
  const { nodes } = yield* threads.getThreadRecords(threadId, ["nodes"], {
    nodeIds: open.map((request) => request.nodeId),
  });
  return open.map((request): OrchestratorMcpOpenRequest => ({
    requestId: request.id,
    runId: nodes.find((node) => node.id === request.nodeId)?.runId ?? null,
    kind: request.kind,
    blocking: request.responseCapability.type === "live",
  }));
});

/** The two fields of a task's status that `requests` decide, as for a task here. */
export const pendingFields = (
  requests: ReadonlyArray<OrchestratorMcpOpenRequest>,
): Pick<OrchestratorMcpDelegateTaskResult, "hasPendingQuestion" | "pendingApproval"> => {
  const blocking = requests.filter((request) => request.blocking);
  return {
    hasPendingQuestion: blocking.some((request) => request.kind === "user_input"),
    pendingApproval:
      blocking.flatMap(({ requestId, kind, runId }) =>
        isApprovalKind(kind) && runId !== null ? [{ requestId, kind, runId }] : [],
      )[0] ?? null,
  };
};

const wakePrefix = (taskId: NodeId) => `message:remote-task-question:${taskId}:`;

const questionText = (
  task: OrchestrationV2Subagent,
  remote: OrchestrationV2RemoteTaskChild,
  request: OrchestratorMcpOpenRequest,
) => {
  const there = `environmentId ${remote.environmentId}, threadId ${remote.threadId}, and requestId ${request.requestId}`;
  const situation = request.blocking
    ? "is blocked on a question and cannot continue until it is answered"
    : "asked a question and is still working";
  return `Delegated task ${task.id} on workstation "${remote.label}" ${situation}. Read it with pending_request action read, ${there}. Answer it with action respond when the answer follows from the task or the user's instructions; otherwise ask the user, then answer it. If you are refused, tell the user to answer it on that workstation. If it is no longer pending, it was answered or dismissed.`;
};

/**
 * Wakes a parent here for the questions its task's thread in a linked environment waits on, as
 * `DelegatedTaskQuestionReactor` does for a child here. Approvals wake no parent, there or here.
 */
export const make = (threads: Pick<Threads, "dispatch" | "getThreadRecords">) => {
  // Only spares repeated work: a wake's command id is what keeps it from being sent twice.
  const woken = new Map<NodeId, ReadonlySet<RuntimeRequestId>>();

  /** A follow-up shares its thread there with other tasks, whose runs' requests are theirs. */
  const ownRequests = Effect.fn("RemoteTaskRequests.ownRequests")(function* (
    task: OrchestrationV2Subagent,
    requests: ReadonlyArray<OrchestratorMcpOpenRequest>,
  ) {
    const remote = task.remoteChild;
    if (remote === undefined) return [];
    if (requests.every(({ runId }) => runId === null || runId === remote.runId)) return requests;
    const { subagents } = yield* threads.getThreadRecords(task.threadId, ["subagents"]);
    const others = new Set(
      subagents.flatMap((other) =>
        other.id !== task.id &&
        other.remoteChild?.environmentId === remote.environmentId &&
        other.remoteChild.threadId === remote.threadId &&
        other.remoteChild.runId !== undefined
          ? [other.remoteChild.runId]
          : [],
      ),
    );
    return requests.filter(({ runId }) => runId === null || !others.has(runId));
  });

  const cancelQueuedWakes = Effect.fn("RemoteTaskRequests.cancelQueuedWakes")(function* (
    parentThreadId: ThreadId,
    taskId: NodeId,
    stillOpen: ReadonlySet<string>,
  ) {
    const { runs } = yield* threads.getThreadRecords(parentThreadId, ["runs"], {
      runStatuses: ["queued"],
    });
    const prefix = wakePrefix(taskId);
    for (const run of runs) {
      if (run.status !== "queued" || !run.userMessageId.startsWith(prefix)) continue;
      const requestId = run.userMessageId.slice(prefix.length);
      if (stillOpen.has(requestId)) continue;
      yield* threads
        .dispatch({
          type: "queued-run.cancel",
          commandId: CommandId.make(`server:remote-task-question-cancel:${taskId}:${requestId}`),
          threadId: parentThreadId,
          runId: run.id,
        })
        .pipe(Effect.ignoreCause({ log: true }));
    }
  });

  const wake = Effect.fn("RemoteTaskRequests.wake")(function* (
    task: OrchestrationV2Subagent,
    remote: OrchestrationV2RemoteTaskChild,
    request: OrchestratorMcpOpenRequest,
  ) {
    const label = reportLabel(task.title?.trim() || task.prompt);
    yield* threads.dispatch({
      type: "message.dispatch",
      commandId: CommandId.make(`server:remote-task-question:${task.id}:${request.requestId}`),
      threadId: task.threadId,
      messageId: MessageId.make(`${wakePrefix(task.id)}${request.requestId}`),
      text: questionText(task, remote, request),
      notification: {
        source: { kind: "delegated_task", taskIds: [task.id] },
        outcome: "updated",
        summary: `Delegated task${label === undefined ? "" : ` "${label}"`} has a question`,
      },
      attachments: [],
      dispatchMode: { type: "queue_after_active" },
      createdBy: "agent",
      creationSource: "server",
    });
  });

  /**
   * Takes in what one follow of a task found its thread there waiting on: wakes the parent for
   * each new question and drops a queued wake whose question is no longer open. An older peer
   * says nothing (`undefined`), which is not news. A failure is logged and tried again on the
   * next follow, never failing the follow itself.
   */
  const observe = Effect.fn("RemoteTaskRequests.observe")(
    function* (
      parentThreadId: ThreadId,
      taskId: NodeId,
      requests: ReadonlyArray<OrchestratorMcpOpenRequest> | undefined,
    ) {
      if (requests === undefined) return;
      const before = woken.get(taskId);
      if (requests.length === 0 && before?.size === 0) return;
      // Read again: the follow may have waited a while, and the task may have ended meanwhile.
      const { thread, subagents } = yield* threads.getThreadRecords(parentThreadId, ["subagents"], {
        subagentIds: [taskId],
      });
      const task = subagents[0];
      if (task?.remoteChild === undefined || task.result !== null) return;
      const questions = (yield* ownRequests(task, requests)).filter(
        (request) => request.kind === "user_input",
      );
      const open = new Set(questions.map((request) => request.requestId));
      if (before === undefined || [...before].some((requestId) => !open.has(requestId))) {
        yield* cancelQueuedWakes(parentThreadId, taskId, open);
      }
      const told = new Set([...open].filter((requestId) => before?.has(requestId)));
      woken.set(taskId, told);
      if (thread.archivedAt !== null || thread.deletedAt !== null) return;
      for (const request of questions) {
        if (told.has(request.requestId)) continue;
        yield* wake(task, task.remoteChild, request).pipe(
          Effect.catchTags({
            OrchestratorCommandPreviouslyRejectedError: (error) =>
              Effect.logWarning("A remote task's question wake was rejected", error),
          }),
        );
        told.add(request.requestId);
      }
    },
    Effect.ignoreCause({ log: true }),
  );

  /** Drops the queued wakes of a task that ended here, which can no longer use an answer. */
  const ended = Effect.fn("RemoteTaskRequests.ended")(
    function* (parentThreadId: ThreadId, taskId: NodeId) {
      woken.delete(taskId);
      yield* cancelQueuedWakes(parentThreadId, taskId, new Set());
    },
    Effect.ignoreCause({ log: true }),
  );

  return { observe, ended, ownRequests };
};
