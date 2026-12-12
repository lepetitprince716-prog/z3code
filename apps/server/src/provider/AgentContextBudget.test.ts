import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import { EnvironmentId, isHandoffBrief, ProviderInstanceId, ThreadId } from "@t3tools/contracts";
import { McpProviderSessions } from "@t3tools/provider-core/server/McpProviderSessions";
import { PI_DIRECT_TOOLS } from "@t3tools/provider-core/server/mcpSession";
import * as ThreadViewers from "../orchestration-v2/ThreadViewers.ts";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { McpSchema, McpServer } from "effect/ai";

import { AssetSigner } from "../assets/AssetSigner.ts";
import { BrowserBackend } from "../browser/BrowserBackend.ts";
import { ServerSecretStore } from "../auth/ServerSecretStore.ts";
import { ServerConfig } from "../config.ts";
import { ServerEnvironment } from "../environment/ServerEnvironment.ts";
import { GitManager } from "../git/GitManager.ts";
import { GitWorkflowService } from "../git/GitWorkflowService.ts";
import { HostResources } from "../resourceTelemetry/HostResources.ts";
import { Jobs } from "../jobs/Jobs.ts";
import { ProviderSessionManagerV2 } from "../orchestration-v2/ProviderSessionManager.ts";
import { TaskFolders } from "../workspace/TaskFolders.ts";
import { WorkspaceFolders } from "../workspace/WorkspaceFolders.ts";
import * as McpHttpServer from "../mcp/McpHttpServer.ts";
import * as McpToolExposure from "../mcp/McpToolExposure.ts";
import * as McpInvocationContext from "../mcp/McpInvocationContext.ts";
import {
  CLAUDE_PROVIDER,
  makeClaudeQueryOptions,
} from "../orchestration-v2/Adapters/ClaudeAdapterV2.ts";
import { OrchestratorV2 } from "../orchestration-v2/Orchestrator.ts";
import { ProviderAdapterRegistryV2 } from "../orchestration-v2/ProviderAdapterRegistry.ts";
import { ThreadLaunchService } from "../orchestration-v2/ThreadLaunchService.ts";
import { ThreadManagementService } from "../orchestration-v2/ThreadManagementService.ts";
import { ThreadSearch } from "../orchestration-v2/ThreadSearch.ts";
import { PeerForwarding } from "../peer/PeerForwarding.ts";
import { PeerLinks } from "../peer/PeerLinks.ts";
import { handoffPrompt, RemoteDelegation } from "../peer/RemoteDelegation.ts";
import { ManagedProjectFolders } from "../project/ManagedProjectFolders.ts";
import { ProjectService } from "../project/ProjectService.ts";
import { ProjectSetupScriptRunner } from "../project/ProjectSetupScriptRunner.ts";
import { ScheduledTaskService } from "../scheduledTasks/ScheduledTaskService.ts";
import { ServerSettingsService } from "../serverSettings.ts";
import { GitVcsDriver } from "../vcs/GitVcsDriver.ts";
import { VcsStatusBroadcaster } from "../vcs/VcsStatusBroadcaster.ts";
import { buildCodexAdditionalContext } from "./CodexDeveloperInstructions.ts";
import { DocumentText } from "./DocumentText.ts";
import { ProviderRegistry } from "./ProviderRegistry.ts";
import budget from "./agentContextBudget.json" with { type: "json" };

// Registration only stores tool definitions, so the handlers' services are never called.
const toolHandlerServices = Layer.mergeAll(
  Layer.mock(AssetSigner)({}),
  Layer.mock(BrowserBackend)({}),
  Layer.mock(DocumentText)({}),
  Layer.mock(GitVcsDriver)({}),
  Layer.mock(GitWorkflowService)({}),
  Layer.mock(HostResources)({}),
  Layer.mock(Jobs)({}),
  Layer.mock(ProviderSessionManagerV2)({}),
  Layer.mock(TaskFolders)({}),
  Layer.mock(WorkspaceFolders)({}),
  Layer.mock(ManagedProjectFolders)({ namedProjectsRoot: "" }),
  Layer.mock(McpProviderSessions)({}),
  ThreadViewers.layer,
  Layer.mock(OrchestratorV2)({}),
  Layer.mock(PeerForwarding)({}),
  Layer.mock(PeerLinks)({}),
  Layer.mock(ProjectService)({}),
  Layer.mock(ProjectSetupScriptRunner)({}),
  Layer.mock(ProviderAdapterRegistryV2)({}),
  Layer.mock(ProviderRegistry)({}),
  Layer.mock(GitManager)({}),
  Layer.mock(RemoteDelegation)({}),
  Layer.mock(ScheduledTaskService)({}),
  NodeSqliteClient.layer({ filename: ":memory:" }),
  ServerConfig.layerTest(process.cwd(), { prefix: "t3-agent-context-budget-" }),
  Layer.mock(ServerEnvironment)({}),
  Layer.mock(ServerSecretStore)({}),
  Layer.mock(ServerSettingsService)({}),
  Layer.mock(ThreadLaunchService)({}),
  Layer.mock(ThreadManagementService)({}),
  Layer.mock(ThreadSearch)({}),
  Layer.mock(VcsStatusBroadcaster)({}),
).pipe(Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)));

const utf8Bytes = (text: string) => Buffer.byteLength(text, "utf8");

const workstation = { name: "台".repeat(64), note: "a".repeat(512) };

const claudeSystemAppend = () => {
  const { systemPrompt } = makeClaudeQueryOptions({
    modelSelection: {
      instanceId: ProviderInstanceId.make(CLAUDE_PROVIDER),
      model: "claude-opus-5-5",
    },
    nativeThreadId: "context-budget",
    workstation,
    resume: false,
    cwd: null,
    mcpServers: { z3code: { type: "http", url: "http://127.0.0.1/mcp" } },
  });
  return typeof systemPrompt === "object" && "append" in systemPrompt ? systemPrompt.append : "";
};

const codexAdditionalContext = () =>
  Object.values(
    buildCodexAdditionalContext({
      workstation,
      model: "gpt-6.1-sol",
      modelName: "GPT-6.1 Sol",
      reasoningEffort: "high",
    }),
  )
    .map((entry) => entry.value)
    .join("");

const handoffSize = () => {
  const environmentId = EnvironmentId.make("a".repeat(36));
  const brief = {
    goal: "中".repeat(680),
    currentState: '"\n',
    decisions: "ok",
    blockers: "no",
    nextSteps: "go",
  };
  const card = {
    id: "c".repeat(64),
    kind: "dispatch",
    from: {
      environmentId,
      threadId: ThreadId.make("b".repeat(36)),
      providerInstanceId: ProviderInstanceId.make("codex"),
      model: "gpt-6.1-sol",
    },
    to: { environmentId: EnvironmentId.make("d".repeat(36)) },
    createdAt: "2026-08-16T10:00:00Z",
    task: { id: "example-7", home: environmentId },
    brief,
  } as const;
  const bytes = utf8Bytes(Object.values(brief).join(""));
  expect(bytes).toBe(2048);
  expect(isHandoffBrief(brief)).toBe(true);
  expect(isHandoffBrief({ ...brief, goal: brief.goal + "x" })).toBe(false);
  const message = handoffPrompt(card);
  if (!message) throw new Error("Expected a handoff prompt");
  expect(message).toContain(brief.goal);
  expect(message).toContain("example-7");
  const withRefs = handoffPrompt({
    ...card,
    refs: [{ repository: "long".repeat(200), ref: "main" }],
  });
  if (!withRefs) throw new Error("Expected a reference to the card");
  expect(withRefs).toContain("thread_read");
  expect(withRefs).toContain(brief.goal);
  expect(utf8Bytes(withRefs) - bytes).toBeLessThanOrEqual(512);
  return { handoffEnvelopeBytes: utf8Bytes(message) - bytes, handoffBriefBytes: bytes };
};

const layerAdvertisedTools = Layer.mergeAll(
  McpHttpServer.layerTools,
  McpHttpServer.layerToolSearch,
).pipe(
  Layer.provideMerge(McpHttpServer.layerInProcessMcpServer),
  Layer.provide(toolHandlerServices),
);

// Claude Code loads these tools up front instead of behind ToolSearch.
it.effect("only background_wait and send_to_user ask Claude Code to load them up front", () =>
  Effect.gen(function* () {
    const mcp = yield* McpServer.McpServer;
    const alwaysLoad = mcp.tools
      .filter(({ tool }) => tool._meta?.["anthropic/alwaysLoad"] !== undefined)
      .map(({ tool }) => [tool.name, tool._meta]);
    expect(alwaysLoad).toEqual([
      ["background_wait", { "anthropic/alwaysLoad": true }],
      ["send_to_user", { "anthropic/alwaysLoad": true }],
    ]);
  }).pipe(Effect.provide(layerAdvertisedTools)),
);

it.effect("agent context matches the committed budget", () =>
  Effect.gen(function* () {
    const mcp = yield* McpServer.McpServer;
    const names = mcp.tools.map(({ tool }) => tool.name);
    const exposure = McpToolExposure.make(
      () => [],
      () => Effect.void,
    );
    const direct = (mode: "deferred" | "deferred-proxy") =>
      names.filter((name) => exposure.isListed("fresh", name, mode)).sort();
    expect(direct("deferred")).toEqual([
      "delegate_task",
      "orchestrator_capabilities",
      "tool_search",
    ]);
    expect(direct("deferred-proxy")).toEqual(["delegate_task", "tool_call", "tool_search"]);
    expect(names).toEqual(expect.arrayContaining([...PI_DIRECT_TOOLS]));
    const measured = {
      ...handoffSize(),
      upfrontTools: Math.max(
        PI_DIRECT_TOOLS.length,
        direct("deferred").length,
        direct("deferred-proxy").length,
        mcp.tools.filter(({ tool }) => tool._meta?.["anthropic/alwaysLoad"] === true).length,
      ),
      claudeSystemAppendBytes: utf8Bytes(claudeSystemAppend()),
      codexAdditionalContextBytes: utf8Bytes(codexAdditionalContext()),
      // The model sees these fields. outputSchema and annotations are protocol metadata.
      mcpToolListJsonBytes: utf8Bytes(
        JSON.stringify(
          mcp.tools
            // No agent in a thread is offered these, so they cost no agent any context.
            .filter(({ annotations }) => {
              const enabledWhen = Context.getOrUndefined(annotations, McpSchema.EnabledWhen);
              return enabledWhen !== McpInvocationContext.hiddenFromThreads;
            })
            .map(({ tool }) => ({
              name: tool.name,
              description: tool.description,
              inputSchema: tool.inputSchema,
            })),
        ),
      ),
    };

    expect(measured.claudeSystemAppendBytes).toBeLessThanOrEqual(2048);
    expect(measured.codexAdditionalContextBytes).toBeLessThanOrEqual(2048);
    expect(measured.upfrontTools).toBeLessThanOrEqual(3);
    expect(measured.mcpToolListJsonBytes).toBeLessThanOrEqual(20 * 1024);
    expect(measured.handoffEnvelopeBytes).toBeLessThanOrEqual(512);
    expect(measured.handoffBriefBytes).toBeLessThanOrEqual(2048);
    expect(
      measured,
      "Set agentContextBudget.json to the measured values. Before you cut text to fit, run the evals that cover it (evals/README.md).",
    ).toEqual(budget);
  }).pipe(Effect.provide(layerAdvertisedTools)),
);
