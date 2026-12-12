import { ORCHESTRATION_V2_WS_METHODS, WS_METHODS, type WsRpcGroup } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as References from "effect/References";
import type * as RpcGroup from "effect/rpc/RpcGroup";
import * as RpcMiddleware from "effect/rpc/RpcMiddleware";

import { rpcRequestDuration, rpcRequestsTotal, withMetrics } from "./Metrics.ts";

type WsRpcMethod = RpcGroup.Rpcs<typeof WsRpcGroup>["_tag"];

// Trace queries and dashboards depend on these labels, including deviations from method prefixes.
const RPC_AGGREGATES = {
  [ORCHESTRATION_V2_WS_METHODS.dispatchCommand]: "orchestrationV2",
  [ORCHESTRATION_V2_WS_METHODS.getWorkflowScript]: "orchestration",
  [ORCHESTRATION_V2_WS_METHODS.getNativeChildWork]: "orchestration",
  [ORCHESTRATION_V2_WS_METHODS.stopWorkflow]: "orchestration",
  [ORCHESTRATION_V2_WS_METHODS.forceStopThread]: "orchestration",
  [ORCHESTRATION_V2_WS_METHODS.getTurnItem]: "orchestration",
  [ORCHESTRATION_V2_WS_METHODS.translateReasoning]: "orchestration",
  [ORCHESTRATION_V2_WS_METHODS.searchThreads]: "orchestration",
  [ORCHESTRATION_V2_WS_METHODS.searchThread]: "orchestration",
  [ORCHESTRATION_V2_WS_METHODS.searchThreadStream]: "orchestration",
  [ORCHESTRATION_V2_WS_METHODS.getArchivedShellSnapshot]: "orchestration",
  [ORCHESTRATION_V2_WS_METHODS.getThreadFamily]: "orchestration",
  [ORCHESTRATION_V2_WS_METHODS.getThreadTitles]: "orchestration",
  [ORCHESTRATION_V2_WS_METHODS.getThreadLinkMetadata]: "orchestration",
  [ORCHESTRATION_V2_WS_METHODS.getWorktreeThreadIds]: "orchestration",
  [ORCHESTRATION_V2_WS_METHODS.getOlderSettledThreads]: "orchestration",
  [ORCHESTRATION_V2_WS_METHODS.getThreadProjection]: "orchestrationV2",
  [ORCHESTRATION_V2_WS_METHODS.launchThread]: "orchestration",
  [ORCHESTRATION_V2_WS_METHODS.subscribeShell]: "orchestrationV2",
  [ORCHESTRATION_V2_WS_METHODS.subscribeThread]: "orchestrationV2",
  [ORCHESTRATION_V2_WS_METHODS.subscribeCommandOutput]: "orchestrationV2",
  [ORCHESTRATION_V2_WS_METHODS.subscribePromptSuggestion]: "orchestrationV2",
  [WS_METHODS.projectsMutate]: "orchestration",
  [WS_METHODS.serverProbe]: "server",
  [WS_METHODS.serverGetConfig]: "server",
  [WS_METHODS.serverRefreshProviders]: "server",
  [WS_METHODS.toolsList]: "server",
  [WS_METHODS.toolsAgentMcpServers]: "server",
  [WS_METHODS.serverUpsertKeybinding]: "server",
  [WS_METHODS.serverRemoveKeybinding]: "server",
  [WS_METHODS.serverRunStorageCleanup]: "server",
  [WS_METHODS.serverGetStorageCleanupReport]: "server",
  [WS_METHODS.serverGetDatabaseStorage]: "server",
  [WS_METHODS.serverReclaimDatabaseSpace]: "server",
  [WS_METHODS.peerLinksList]: "peerLinks",
  [WS_METHODS.peerLinksNames]: "peerLinks",
  [WS_METHODS.peerLinksLink]: "peerLinks",
  [WS_METHODS.peerLinksUnlink]: "peerLinks",
  [WS_METHODS.peerLinksDecideHandoff]: "peerLinks",
  [WS_METHODS.serverGetSettings]: "server",
  [WS_METHODS.serverUpdateSettings]: "server",
  [WS_METHODS.serverListAcpRegistrySessions]: "server",
  [WS_METHODS.serverImportAcpRegistrySession]: "server",
  [WS_METHODS.serverDeleteAcpRegistrySession]: "server",
  [WS_METHODS.serverGetProviderRuntimeModeLimits]: "server",
  [WS_METHODS.serverReadBrowserAvailability]: "server",
  [WS_METHODS.browserReadTaskSpace]: "browser",
  [WS_METHODS.browserOpenUrl]: "browser",
  [WS_METHODS.jobsList]: "jobs",
  [WS_METHODS.jobsReadLog]: "jobs",
  [WS_METHODS.jobsStop]: "jobs",
  [WS_METHODS.serverGetNetworkDiagnostics]: "server",
  [WS_METHODS.serverGetTraceDiagnostics]: "server",
  [WS_METHODS.serverGetProcessDiagnostics]: "server",
  [WS_METHODS.serverGetHostResources]: "server",
  [WS_METHODS.serverGetProcessResourceHistory]: "server",
  [WS_METHODS.serverGetResourceTelemetryHistory]: "server",
  [WS_METHODS.serverRetryResourceTelemetry]: "server",
  [WS_METHODS.serverCheckOtlpEndpoint]: "server",
  [WS_METHODS.serverListTextGeneratorModels]: "server",
  [WS_METHODS.serverGetUsageSummary]: "server",
  [WS_METHODS.metersThread]: "meters",
  [WS_METHODS.metersDaily]: "meters",
  [WS_METHODS.serverSignalProcess]: "server",
  [WS_METHODS.sessionProcesses]: "server",
  [WS_METHODS.sessionStopProcess]: "server",
  [WS_METHODS.sessionPreviewFreeMemory]: "server",
  [WS_METHODS.sessionFreeMemory]: "server",
  [WS_METHODS.serverLidSleep]: "server",
  [WS_METHODS.serverSetLidSleep]: "server",
  [WS_METHODS.serverReportClientActivity]: "server",
  [WS_METHODS.scheduledTasksSubscribe]: "scheduledTasks",
  [WS_METHODS.scheduledTasksUpsert]: "scheduledTasks",
  [WS_METHODS.scheduledTasksSetEnabled]: "scheduledTasks",
  [WS_METHODS.scheduledTasksDelete]: "scheduledTasks",
  [WS_METHODS.scheduledTasksRunNow]: "scheduledTasks",
  [WS_METHODS.scheduledTasksRotateWebhookToken]: "scheduledTasks",
  [WS_METHODS.scheduledTasksListWebhookDeliveries]: "scheduledTasks",
  [WS_METHODS.scheduledTasksGetWebhookDelivery]: "scheduledTasks",
  [WS_METHODS.instructionsList]: "instructions",
  [WS_METHODS.instructionsRead]: "instructions",
  [WS_METHODS.instructionsWrite]: "instructions",
  [WS_METHODS.instructionsUndo]: "instructions",
  [WS_METHODS.instructionsShare]: "instructions",
  [WS_METHODS.instructionsAcceptStyle]: "instructions",
  [WS_METHODS.instructionsInventory]: "instructions",
  [WS_METHODS.tasksBoard]: "tasks",
  [WS_METHODS.tasksAssign]: "tasks",
  [WS_METHODS.tasksClose]: "tasks",
  [WS_METHODS.tasksRelease]: "tasks",
  [WS_METHODS.tasksDeferStale]: "tasks",
  [WS_METHODS.tasksSubscribeAssignments]: "tasks",
  [WS_METHODS.projectsListEntries]: "workspace",
  [WS_METHODS.projectsListIgnoredFiles]: "workspace",
  [WS_METHODS.projectsReadFile]: "workspace",
  [WS_METHODS.projectsSearchContents]: "workspace",
  [WS_METHODS.projectsSearchEntries]: "workspace",
  [WS_METHODS.projectsWriteFile]: "workspace",
  [WS_METHODS.projectsEnsureScratch]: "orchestration",
  [WS_METHODS.projectsCreateNew]: "orchestration",
  [WS_METHODS.projectsCreateFromThread]: "orchestration",
  [WS_METHODS.threadsMoveWorkspace]: "orchestration",
  [WS_METHODS.shellOpenInEditor]: "workspace",
  [WS_METHODS.filesystemBrowse]: "workspace",
  [WS_METHODS.workspaceListFolders]: "workspace",
  [WS_METHODS.workspaceScanFolders]: "workspace",
  [WS_METHODS.workspaceTaskFolder]: "workspace",
  [WS_METHODS.workspaceAddTaskFolderRepository]: "workspace",
  [WS_METHODS.workspaceLayoutCommands]: "workspace",
  [WS_METHODS.workspaceApproveLayoutCommands]: "workspace",
  [WS_METHODS.filesystemGetMetadata]: "workspace",
  [WS_METHODS.agentSessionsScan]: "workspace",
  [WS_METHODS.agentSessionsImport]: "workspace",
  [WS_METHODS.assetsCreateUrl]: "workspace",
  [WS_METHODS.assetsPersistChatAttachments]: "orchestration",
  [WS_METHODS.attachmentsCreateUploadUrl]: "workspace",
  [WS_METHODS.attachmentsDelete]: "workspace",
  [WS_METHODS.subscribeVcsStatus]: "vcs",
  [WS_METHODS.subscribeVcsBranch]: "vcs",
  [WS_METHODS.vcsRefreshBranch]: "vcs",
  [WS_METHODS.subscribeWorktreeSetup]: "vcs",
  [WS_METHODS.worktreeSetupCancel]: "vcs",
  [WS_METHODS.subscribeResourceTelemetry]: "server",
  [WS_METHODS.vcsRefreshStatus]: "vcs",
  [WS_METHODS.vcsListRefs]: "vcs",
  [WS_METHODS.vcsCreateWorktree]: "vcs",
  [WS_METHODS.vcsRemoveWorktree]: "vcs",
  [WS_METHODS.vcsCreateRef]: "vcs",
  [WS_METHODS.vcsSwitchRef]: "vcs",
  [WS_METHODS.vcsInit]: "vcs",
  [WS_METHODS.terminalOpen]: "terminal",
  [WS_METHODS.terminalAttach]: "terminal",
  [WS_METHODS.terminalObserve]: "terminal",
  [WS_METHODS.terminalWrite]: "terminal",
  [WS_METHODS.terminalResize]: "terminal",
  [WS_METHODS.terminalClear]: "terminal",
  [WS_METHODS.terminalClose]: "terminal",
  [WS_METHODS.subscribeTerminalMetadata]: "terminal",
  [WS_METHODS.subscribeDiscoveredLocalServers]: "preview",
  [WS_METHODS.previewStopLocalServer]: "preview",
  [WS_METHODS.subscribeServerConfig]: "server",
  [WS_METHODS.subscribeServerLifecycle]: "server",
  [WS_METHODS.subscribeAuthAccess]: "auth",
} as const satisfies Readonly<Record<WsRpcMethod, string>>;

const RPC_SPAN_PREFIX = "ws.rpc";
const DEFAULT_RPC_SPAN_ATTRIBUTES = {
  "rpc.transport": "websocket",
  "rpc.system": "effect-rpc",
} as const;
const RPC_METHODS_WITH_TRACING_DISABLED: ReadonlySet<string> = new Set([
  WS_METHODS.serverGetNetworkDiagnostics,
  WS_METHODS.serverGetTraceDiagnostics,
  WS_METHODS.serverGetProcessDiagnostics,
  WS_METHODS.serverGetProcessResourceHistory,
  WS_METHODS.serverSignalProcess,
]);

/** Add after RpcScopeAuthorization to wrap authorization and record rejected calls. */
export class RpcInstrumentation extends RpcMiddleware.Service<RpcInstrumentation>()(
  "t3/server/RpcInstrumentation",
) {}

export const rpcInstrumentationLayer = Layer.succeed(RpcInstrumentation)((effect, { rpc }) => {
  const method = rpc._tag;
  const measured = effect.pipe(
    withMetrics({ counter: rpcRequestsTotal, timer: rpcRequestDuration, attributes: { method } }),
  );

  if (RPC_METHODS_WITH_TRACING_DISABLED.has(method)) {
    return measured.pipe(Effect.provideService(References.TracerEnabled, false));
  }
  // The ambient span is the socket's `GET /ws` request, open for the whole connection. Parenting
  // every call to it grows one trace past the collector's per-trace limit, which then drops it.
  return Effect.currentParentSpan.pipe(
    Effect.option,
    Effect.flatMap((connection) =>
      measured.pipe(
        Effect.withSpan(`${RPC_SPAN_PREFIX}.${method}`, {
          root: true,
          links: Option.match(connection, {
            onNone: () => [],
            onSome: (span) => [{ span, attributes: {} }],
          }),
          attributes: {
            ...DEFAULT_RPC_SPAN_ATTRIBUTES,
            "rpc.method": method,
            "rpc.aggregate": RPC_AGGREGATES[method as WsRpcMethod],
          },
        }),
      ),
    ),
  );
});
