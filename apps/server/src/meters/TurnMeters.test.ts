import { assert, it } from "@effect/vitest";
import {
  EventId,
  MessageId,
  type ModelSelection,
  NodeId,
  ProjectId,
  ProviderDriverKind,
  ProviderInstanceId,
  ProviderThreadId,
  ProviderTurnId,
  RunAttemptId,
  RunId,
  RuntimeRequestId,
  ThreadId,
  TurnItemId,
  type TurnTokenUsage,
  turnMeterRates,
  UsageDay,
} from "@t3tools/contracts";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";

import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import * as TurnMeters from "./TurnMeters.ts";

const layerTest = Layer.mergeAll(
  TurnMeters.layer,
  ProjectionStore.layer.pipe(Layer.provide(NodeCrypto.layerDigest)),
).pipe(Layer.provideMerge(SqlitePersistence.layerMemory));

const modelSelection = {
  instanceId: ProviderInstanceId.make("claude"),
  model: "claude-sonnet-4-6",
} satisfies ModelSelection;
const driver = ProviderDriverKind.make("claudeAgent");
const providerInstanceId = modelSelection.instanceId;
const at = (iso: string) => DateTime.makeUnsafe(Date.parse(iso));

const createThread = Effect.fn("createThread")(function* (threadId: ThreadId) {
  const store = yield* ProjectionStore.ProjectionStoreV2;
  const now = at("2026-12-11T00:00:00.000Z");
  yield* store.apply({
    id: EventId.make(`event:${threadId}:created`),
    type: "thread.created",
    threadId,
    occurredAt: now,
    payload: {
      createdBy: "user",
      creationSource: "web",
      id: threadId,
      projectId: ProjectId.make("project:meters"),
      title: "Meters",
      providerInstanceId,
      modelSelection,
      runtimeMode: "full-access",
      interactionMode: "default",
      branch: null,
      worktreePath: null,
      activeProviderThreadId: null,
      lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: threadId },
      forkedFrom: null,
      createdAt: now,
      updatedAt: now,
      archivedAt: null,
      settledOverride: null,
      settledAt: null,
      lastVisitedAt: null,
      deletedAt: null,
    },
  });
});

interface ItemInput {
  readonly type: "reasoning" | "assistant_message" | "command_execution" | "user_input_request";
  readonly startedAt: string;
  readonly completedAt: string | null;
  readonly child?: boolean;
}

/** One run with one attempt and its root provider turn, as the projection records them. */
const recordRun = Effect.fn("recordRun")(function* (input: {
  readonly threadId: ThreadId;
  readonly name: string;
  readonly ordinal: number;
  readonly status: "running" | "completed";
  readonly startedAt: string;
  readonly completedAt: string | null;
  readonly usage?: TurnTokenUsage;
  readonly items: ReadonlyArray<ItemInput>;
  readonly selection?: ModelSelection;
}) {
  const store = yield* ProjectionStore.ProjectionStoreV2;
  const { threadId, name, selection: runSelection = modelSelection } = input;
  const runInstanceId = runSelection.instanceId;
  const runId = RunId.make(`run:${name}`);
  const attemptId = RunAttemptId.make(`attempt:${name}`);
  const rootNodeId = NodeId.make(`node:${name}`);
  const providerThreadId = ProviderThreadId.make(`provider-thread:${threadId}:${runInstanceId}`);
  const providerTurnId = ProviderTurnId.make(`provider-turn:${name}`);
  const startedAt = at(input.startedAt);
  const completedAt = input.completedAt === null ? null : at(input.completedAt);
  yield* store.apply({
    id: EventId.make(`event:${name}:run`),
    type: "run.created",
    threadId,
    runId,
    nodeId: rootNodeId,
    driver,
    providerInstanceId: runInstanceId,
    occurredAt: startedAt,
    payload: {
      id: runId,
      threadId,
      ordinal: input.ordinal,
      providerInstanceId: runInstanceId,
      modelSelection: runSelection,
      providerThreadId,
      userMessageId: MessageId.make(`message:${name}`),
      rootNodeId,
      activeAttemptId: attemptId,
      status: input.status,
      requestedAt: startedAt,
      startedAt,
      completedAt,
      checkpointId: null,
      contextHandoffId: null,
    },
  });
  yield* store.apply({
    id: EventId.make(`event:${name}:attempt`),
    type: "run-attempt.created",
    threadId,
    runId,
    nodeId: rootNodeId,
    driver,
    occurredAt: startedAt,
    payload: {
      id: attemptId,
      runId,
      attemptOrdinal: 1,
      rootNodeId,
      providerInstanceId: runInstanceId,
      providerThreadId,
      providerTurnId,
      reason: "initial",
      status: input.status,
      startedAt,
      completedAt,
    },
  });
  yield* store.apply({
    id: EventId.make(`event:${name}:provider-turn`),
    type: "provider-turn.updated",
    threadId,
    nodeId: rootNodeId,
    driver,
    occurredAt: startedAt,
    payload: {
      id: providerTurnId,
      providerThreadId,
      nodeId: rootNodeId,
      runAttemptId: attemptId,
      nativeTurnRef: null,
      ordinal: input.ordinal,
      status: input.status,
      startedAt,
      completedAt,
      ...(input.usage === undefined ? {} : { turnTokenUsage: input.usage }),
    },
  });
  for (const [index, item] of input.items.entries()) {
    const itemId = TurnItemId.make(`item:${name}:${index}`);
    const base = {
      id: itemId,
      threadId,
      runId,
      nodeId: rootNodeId,
      providerThreadId,
      providerTurnId,
      nativeItemRef: null,
      parentItemId: item.child === true ? TurnItemId.make(`item:${name}:parent`) : null,
      ordinal: input.ordinal * 100 + index,
      status: item.completedAt === null ? ("running" as const) : ("completed" as const),
      title: null,
      startedAt: at(item.startedAt),
      completedAt: item.completedAt === null ? null : at(item.completedAt),
      updatedAt: at(item.completedAt ?? item.startedAt),
    };
    yield* store.apply({
      id: EventId.make(`event:${name}:item:${index}`),
      type: "turn-item.updated",
      threadId,
      runId,
      nodeId: rootNodeId,
      driver,
      occurredAt: base.updatedAt,
      payload:
        item.type === "command_execution"
          ? { ...base, type: "command_execution", input: "vp test run" }
          : item.type === "reasoning"
            ? { ...base, type: "reasoning", text: "Thinking", streaming: false }
            : item.type === "user_input_request"
              ? {
                  ...base,
                  type: "user_input_request",
                  requestId: RuntimeRequestId.make(`request:${name}:${index}`),
                  questions: [],
                }
              : {
                  ...base,
                  type: "assistant_message",
                  messageId: MessageId.make(`message:${name}:${index}`),
                  text: "Done.",
                  streaming: false,
                },
    });
  }
});

const threadA = ThreadId.make("thread:meters:a");
const threadB = ThreadId.make("thread:meters:b");

// Usage as the adapters normalize it from the recorded `simple` fixtures: Claude's result reports
// input 3, cache read 9455, cache write 2338 and output 6; Codex's last token count reports input
// 22730 including 6912 cached, cache write 0 and output 7.
const claudeUsage: TurnTokenUsage = {
  usageScope: "main_agent",
  usageStatus: "complete",
  inputTokens: 11796,
  cachedInputTokens: 9455,
  cacheCreationTokens: 2338,
  outputTokens: 6,
  hasSubagents: false,
};
const codexUsage: TurnTokenUsage = {
  usageScope: "main_agent",
  usageStatus: "complete",
  inputTokens: 22730,
  cachedInputTokens: 6912,
  cacheCreationTokens: 0,
  outputTokens: 7,
  reasoningTokens: 0,
  hasSubagents: false,
};

const recordTurns = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`
    INSERT INTO projection_projects (
      project_id, title, workspace_root, scripts_json, created_at, updated_at
    )
    VALUES (
      'project:meters', 'Meters', '/tmp/meters', '[]',
      '2026-12-11T00:00:00.000Z', '2026-12-11T00:00:00.000Z'
    )
  `;
  yield* createThread(threadA);
  yield* createThread(threadB);
  // The driver comes from the provider thread; Codex has none recorded here.
  yield* (yield* ProjectionStore.ProjectionStoreV2).apply({
    id: EventId.make("event:provider-thread"),
    type: "provider-thread.updated",
    threadId: threadA,
    driver,
    providerInstanceId,
    occurredAt: at("2026-12-11T00:00:00.000Z"),
    payload: {
      id: ProviderThreadId.make(`provider-thread:${threadA}:${providerInstanceId}`),
      driver,
      providerInstanceId,
      providerSessionId: null,
      appThreadId: threadA,
      ownerNodeId: null,
      nativeThreadRef: null,
      nativeConversationHeadRef: null,
      status: "idle",
      firstRunOrdinal: null,
      lastRunOrdinal: null,
      handoffIds: [],
      forkedFrom: null,
      pendingBackgroundTasks: [],
      contextUsage: null,
      nativeMetadata: null,
      goal: null,
      createdAt: at("2026-12-11T00:00:00.000Z"),
      updatedAt: at("2026-12-11T00:00:00.000Z"),
    },
  });
  // Sent at 03:00:00.000Z; thinking streams from 01.200, the answer ends at 01.800.
  yield* recordRun({
    threadId: threadA,
    name: "claude",
    ordinal: 1,
    status: "completed",
    startedAt: "2026-12-11T03:00:00.000Z",
    completedAt: "2026-12-11T03:00:02.000Z",
    usage: claudeUsage,
    items: [
      {
        type: "reasoning",
        startedAt: "2026-12-11T03:00:01.200Z",
        completedAt: "2026-12-11T03:00:01.500Z",
      },
      {
        type: "assistant_message",
        startedAt: "2026-12-11T03:00:01.600Z",
        completedAt: "2026-12-11T03:00:01.800Z",
      },
    ],
  });
  // Sent at 10:05:00.000Z. A subagent's message at 00.500 is not this agent's output. The command
  // starts at 02.000 and runs until 30.000; the answer ends at 31.500.
  yield* recordRun({
    threadId: threadA,
    name: "codex",
    ordinal: 2,
    status: "completed",
    startedAt: "2026-12-11T10:05:00.000Z",
    completedAt: "2026-12-11T10:05:32.000Z",
    usage: codexUsage,
    selection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5.6-codex" },
    items: [
      {
        type: "assistant_message",
        startedAt: "2026-12-11T10:05:00.500Z",
        completedAt: "2026-12-11T10:05:40.000Z",
        child: true,
      },
      {
        type: "command_execution",
        startedAt: "2026-12-11T10:05:02.000Z",
        completedAt: "2026-12-11T10:05:30.000Z",
      },
      {
        type: "assistant_message",
        startedAt: "2026-12-11T10:05:31.000Z",
        completedAt: "2026-12-11T10:05:31.500Z",
      },
    ],
  });
  // A local command's counters describe the command, not model work.
  yield* recordRun({
    threadId: threadA,
    name: "local-command",
    ordinal: 3,
    status: "completed",
    startedAt: "2026-12-11T10:06:00.000Z",
    completedAt: "2026-12-11T10:06:00.100Z",
    usage: { ...claudeUsage, localCommand: true },
    items: [],
  });
  // Still running: thinking began at 00.800 and has not ended; nothing is reported yet.
  yield* recordRun({
    threadId: threadB,
    name: "running",
    ordinal: 1,
    status: "running",
    startedAt: "2026-12-11T10:10:00.000Z",
    completedAt: null,
    items: [{ type: "reasoning", startedAt: "2026-12-11T10:10:00.800Z", completedAt: null }],
  });
});

it.effect("counts a question as the first response, not the wait for its answer", () =>
  Effect.gen(function* () {
    yield* createThread(threadA);
    yield* recordRun({
      threadId: threadA,
      name: "question",
      ordinal: 1,
      status: "completed",
      startedAt: "2026-12-11T03:00:00.000Z",
      completedAt: "2026-12-11T03:00:40.000Z",
      items: [
        {
          type: "user_input_request",
          startedAt: "2026-12-11T03:00:00.900Z",
          completedAt: "2026-12-11T03:00:33.000Z",
        },
        {
          type: "assistant_message",
          startedAt: "2026-12-11T03:00:34.000Z",
          completedAt: "2026-12-11T03:00:40.000Z",
        },
      ],
    });
    const meters = yield* TurnMeters.TurnMeters;
    const thread = yield* meters.readThread({ threadId: threadA });
    assert.equal(turnMeterRates(thread.meters).timeToFirstTokenMs, 900);
  }).pipe(Effect.provide(layerTest)),
);

it.effect("meters each turn, thread and day from the recorded turns", () =>
  Effect.gen(function* () {
    yield* recordTurns;
    const meters = yield* TurnMeters.TurnMeters;

    const claudeRun = yield* meters.readThread({
      threadId: threadA,
      runId: RunId.make("run:claude"),
    });
    const claudeMeters = {
      turns: 1,
      reportedTurns: 1,
      inputTokens: 11796,
      outputTokens: 6,
      cacheReadTokens: 9455,
      cacheWriteTokens: 2338,
      cacheReadInputTokens: 11796,
      firstTokenTurns: 1,
      firstTokenMs: 1200,
      streamedOutputTokens: 6,
      streamingMs: 600,
    };
    assert.deepEqual(claudeRun, { meters: claudeMeters, settled: true, network: null });
    const claudeRates = turnMeterRates(claudeRun.meters);
    assert.closeTo(claudeRates.cacheHitRate ?? 0, 9455 / 11796, 1e-12);
    assert.equal(claudeRates.timeToFirstTokenMs, 1200);
    assert.equal(claudeRates.outputTokensPerSecond, 10);

    const thread = yield* meters.readThread({ threadId: threadA });
    assert.deepEqual(thread, {
      meters: {
        turns: 2,
        reportedTurns: 2,
        inputTokens: 34526,
        outputTokens: 13,
        cacheReadTokens: 16367,
        cacheWriteTokens: 2338,
        cacheReadInputTokens: 34526,
        firstTokenTurns: 2,
        firstTokenMs: 3200,
        streamedOutputTokens: 13,
        streamingMs: 30100,
      },
      settled: true,
      network: null,
    });
    const threadRates = turnMeterRates(thread.meters);
    assert.closeTo(threadRates.cacheHitRate ?? 0, 16367 / 34526, 1e-12);
    assert.equal(threadRates.timeToFirstTokenMs, 1600);
    assert.closeTo(threadRates.outputTokensPerSecond ?? 0, 13 / 30.1, 1e-12);

    const running = yield* meters.readThread({ threadId: threadB });
    assert.deepEqual(running, {
      meters: {
        turns: 1,
        reportedTurns: 0,
        inputTokens: 0,
        outputTokens: 0,
        cacheReadInputTokens: 0,
        firstTokenTurns: 1,
        firstTokenMs: 800,
        streamedOutputTokens: 0,
        streamingMs: 0,
      },
      settled: false,
      network: null,
    });
    assert.deepEqual(turnMeterRates(running.meters), {
      cacheHitRate: null,
      timeToFirstTokenMs: 800,
      outputTokensPerSecond: null,
    });

    // 03:00Z on 11 December is the evening of the 10th in New York.
    const daily = yield* meters.readDaily({
      sinceDay: UsageDay.make("2026-12-10"),
      untilDay: UsageDay.make("2026-12-11"),
      timeZone: "America/New_York",
    });
    const codexMeters = {
      turns: 1,
      reportedTurns: 1,
      inputTokens: 22730,
      outputTokens: 7,
      cacheReadTokens: 6912,
      cacheWriteTokens: 0,
      cacheReadInputTokens: 22730,
      firstTokenTurns: 1,
      firstTokenMs: 2000,
      streamedOutputTokens: 7,
      streamingMs: 29500,
    };
    const claudeId = ProviderInstanceId.make("claude");
    const codexId = ProviderInstanceId.make("codex");
    const project = { projectId: ProjectId.make("project:meters"), projectTitle: "Meters" };
    assert.deepEqual(daily, {
      days: [
        { day: UsageDay.make("2026-12-10"), meters: claudeMeters },
        {
          day: UsageDay.make("2026-12-11"),
          meters: { ...codexMeters, turns: 2, firstTokenTurns: 2, firstTokenMs: 2800 },
        },
      ],
      breakdown: {
        periods: [
          { start: "2026-12-10", providerInstanceId: claudeId, meters: claudeMeters },
          { start: "2026-12-11", providerInstanceId: codexId, meters: codexMeters },
          { start: "2026-12-11", providerInstanceId: claudeId, meters: running.meters },
        ],
        groups: [
          {
            providerInstanceId: claudeId,
            driver,
            model: "claude-sonnet-4-6",
            ...project,
            meters: { ...claudeMeters, turns: 2, firstTokenTurns: 2, firstTokenMs: 2000 },
          },
          {
            providerInstanceId: codexId,
            driver: null,
            model: "gpt-5.6-codex",
            ...project,
            meters: codexMeters,
          },
        ],
      },
    });
    const utcDay = yield* meters.readDaily({
      sinceDay: UsageDay.make("2026-12-10"),
      untilDay: UsageDay.make("2026-12-10"),
      timeZone: "UTC",
    });
    assert.deepEqual(utcDay, { days: [], breakdown: { periods: [], groups: [] } });
    const lastDay = yield* meters.readDaily({
      sinceDay: UsageDay.make("2026-12-10"),
      untilDay: UsageDay.make("2026-12-11"),
      sinceTime: "2026-12-10T10:05:00.000Z",
      untilTime: "2026-12-11T10:05:00.000Z",
      timeZone: "UTC",
    });
    assert.deepEqual(lastDay.days, [{ day: UsageDay.make("2026-12-11"), meters: claudeMeters }]);
    assert.deepEqual(lastDay.breakdown?.periods, [
      { start: "2026-12-11T02:05:00.000Z", providerInstanceId: claudeId, meters: claudeMeters },
    ]);
  }).pipe(Effect.provide(layerTest)),
);
