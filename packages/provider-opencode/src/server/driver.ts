import { ProviderDriverKind, type ServerProviderWorkspaceSnapshot } from "@t3tools/contracts";
import { OpenCodeSettings } from "../settings.ts";
import type * as Digest from "effect/crypto/Digest";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Ref from "effect/Ref";
import * as Schedule from "effect/Schedule";
import * as HttpClient from "effect/http/HttpClient";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import * as ProviderHost from "@t3tools/provider-core/server/ProviderHost";
import { expandHomePath } from "@t3tools/provider-core/server/pathExpansion";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { compareSemverVersions } from "@t3tools/shared/semver";
import * as OpenCodeAdapterV2 from "./adapter.ts";
import * as OpenCode2AdapterV2 from "./v2/adapter.ts";
import type * as ProviderAdapter from "@t3tools/provider-core/server/ProviderAdapter";
import { ProviderDriverError } from "@t3tools/provider-core/server/errors";
import { openCodeUsageReader, type OpenCodeUsageReaderEnv } from "./usage.ts";
import {
  checkOpenCodeProviderStatus,
  openCodeProviderModels,
  openCodeSkillsToServerProviderSkills,
  openCodeCommandsToServerProviderSlashCommands,
  makePendingOpenCodeProvider,
  type OpenCodeSessionInventory,
} from "./status.ts";
import { makeManagedServerProvider } from "@t3tools/provider-core/server/managedProvider";
import * as OpenCodeRuntime from "./OpenCodeRuntime.ts";
import {
  makeOpenCodeRuntimeProbe,
  probeOpenCodeBinary,
  type ProbedOpenCode,
} from "./versionProbe.ts";
import * as OpenCode2Client from "./v2/OpenCode2Client.ts";
import * as OpenCode2Server from "./v2/OpenCode2Server.ts";
import {
  defaultProviderContinuationIdentity,
  type ProviderDriver,
  type ProviderInstance,
} from "@t3tools/provider-core/server/driver";
import { withInstanceIdentity } from "@t3tools/provider-core/server/instanceIdentity";
import { mergeProviderInstanceEnvironment } from "@t3tools/provider-core/server/instanceEnvironment";
import {
  providerProbeEnvironment,
  type ServerProviderDraft,
} from "@t3tools/provider-core/server/snapshotProbe";
const decodeOpenCodeSettings = Schema.decodeSync(OpenCodeSettings);

const DRIVER_KIND = ProviderDriverKind.make("opencode");

type OpenCodeRuntimeProbe = Effect.Success<
  ReturnType<typeof makeOpenCodeRuntimeProbe<OpenCodeRuntime.OpenCodeRuntimeError>>
>;

function byOpenCodeRuntime<A, E, R, PE>(
  probed: Effect.Effect<ProbedOpenCode | undefined, PE>,
  paths: { readonly v1: Effect.Effect<A, E, R>; readonly v2: Effect.Effect<A, E, R> },
): Effect.Effect<A, E, R> {
  return probed.pipe(
    Effect.orElseSucceed(() => undefined),
    Effect.flatMap((result) => (result?.generation === "v2" ? paths.v2 : paths.v1)),
  );
}

// An unread catalog keeps what the registry found before rather than the machine catalog.
// Hot reads use the last successful probe; session opens await it to select the correct protocol.
function selectOpenCodeRuntimeAdapter(input: {
  readonly probe: OpenCodeRuntimeProbe;
  readonly resolve: Effect.Effect<ProbedOpenCode, OpenCodeRuntime.OpenCodeRuntimeError>;
  readonly v1: ProviderAdapter.ProviderAdapterV2["Service"];
  readonly v2: ProviderAdapter.ProviderAdapterV2["Service"];
}): ProviderAdapter.ProviderAdapterV2["Service"] {
  const pick = <PE>(probed: Effect.Effect<ProbedOpenCode | undefined, PE>) =>
    byOpenCodeRuntime(probed, { v1: Effect.succeed(input.v1), v2: Effect.succeed(input.v2) });
  const hot = pick(Effect.map(input.probe.lastSuccess, Option.getOrUndefined));
  return {
    instanceId: input.v1.instanceId,
    driver: DRIVER_KIND,
    getCapabilities: Effect.fn("OpenCodeDriver.getCapabilities")(function* () {
      const probed = Option.getOrUndefined(yield* input.probe.lastSuccess);
      const adapter = yield* pick(Effect.succeed(probed));
      const capabilities = yield* adapter.getCapabilities();
      return {
        ...capabilities,
        turns: {
          ...capabilities.turns,
          supportsNativeGoals:
            capabilities.turns.supportsNativeGoals ??
            (probed?.generation === "v2" && compareSemverVersions(probed.version, "2.2.5") >= 0),
        },
      };
    }),
    planSelectionTransition: (transition) =>
      Effect.flatMap(hot, (adapter) => adapter.planSelectionTransition(transition)),
    openSession: (session) =>
      Effect.flatMap(pick(input.resolve), (adapter) => adapter.openSession(session)),
  };
}

export type OpenCodeDriverEnv =
  | OpenCodeAdapterV2.OpenCodeAdapterV2DriverEnv
  | ProviderHost.ProviderHost
  | ChildProcessSpawner.ChildProcessSpawner
  | Digest.Digest
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | HttpClient.HttpClient
  | OpenCodeRuntime.OpenCodeRuntime
  | Path.Path;

export const OpenCodeDriver: ProviderDriver<
  OpenCodeSettings,
  OpenCodeDriverEnv,
  OpenCodeUsageReaderEnv
> = {
  driverKind: DRIVER_KIND,
  metadata: {
    displayName: "OpenCode",
    supportsMultipleInstances: true,
  },
  configSchema: OpenCodeSettings,
  defaultConfig: (): OpenCodeSettings => decodeOpenCodeSettings({}),
  usage: openCodeUsageReader,
  create: Effect.fn("OpencodeDriver.create")(function* ({
    instanceId,
    displayName,
    accentColor,
    environment,
    enabled,
    config,
  }) {
    const openCodeRuntime = yield* OpenCodeRuntime.OpenCodeRuntime;
    const httpClient = yield* HttpClient.HttpClient;
    const host = yield* ProviderHost.ProviderHost;
    const processEnv = yield* mergeProviderInstanceEnvironment(environment);
    const continuationIdentity = defaultProviderContinuationIdentity({
      driverKind: DRIVER_KIND,
      instanceId,
    });
    const withIdentity = withInstanceIdentity({
      instanceId,
      driverKind: DRIVER_KIND,
      displayName,
      accentColor,
      continuationGroupKey: continuationIdentity.continuationKey,
    });
    // Prompts run on an OpenCode server that has the user's MCP servers and plugins loaded.
    const stampIdentity = (snapshot: ServerProviderDraft) => ({
      ...withIdentity(snapshot),
      supportsTextGeneration: false,
    });
    const effectiveConfig = {
      ...config,
      enabled,
      binaryPath: expandHomePath(config.binaryPath, yield* HostProcess.HomeDirectory),
    } satisfies OpenCodeSettings;
    const probeRuntime = (probeEnv: NodeJS.ProcessEnv) =>
      probeOpenCodeBinary(effectiveConfig.binaryPath, probeEnv).pipe(
        Effect.provideService(OpenCodeRuntime.OpenCodeRuntime, openCodeRuntime),
      );
    const runtimeProbe = yield* makeOpenCodeRuntimeProbe(
      probeRuntime(providerProbeEnvironment(processEnv)),
    );
    // A mise shim cannot install OpenCode offline; a session or text generation the user started
    // may, so without a cached result it probes once online and caches what mise installed.
    const resolveRuntime = runtimeProbe.lastSuccess.pipe(
      Effect.flatMap(
        Option.match({
          onSome: Effect.succeed,
          onNone: () => probeRuntime(processEnv).pipe(Effect.tap(runtimeProbe.record)),
        }),
      ),
    );
    const sessionInventory = yield* Ref.make<OpenCodeSessionInventory | undefined>(undefined);
    const workspaceSnapshots = yield* Ref.make<ReadonlyArray<ServerProviderWorkspaceSnapshot>>([]);
    const reportInventory = Effect.fn("OpenCodeDriver.reportInventory")(function* (
      cwd: string,
      inventory: OpenCodeSessionInventory,
    ) {
      yield* Ref.set(sessionInventory, inventory);
      const checkedAt = DateTime.formatIso(yield* DateTime.now);
      yield* Ref.update(workspaceSnapshots, (snapshots) =>
        [...snapshots.filter((entry) => entry.cwd !== cwd), { cwd, checkedAt, ...inventory }].slice(
          -16,
        ),
      );
      yield* snapshot.applySession(readProvider(resolveRuntime));
    });
    const v1Inventory = (inventory: OpenCodeRuntime.OpenCodeInventory) => ({
      models: openCodeProviderModels(effectiveConfig, inventory),
      skills: openCodeSkillsToServerProviderSkills(inventory.skills),
      slashCommands: openCodeCommandsToServerProviderSlashCommands(inventory.commands),
    });
    const openCodeV1Adapter = yield* OpenCodeAdapterV2.OpenCodeAdapterV2Driver.create({
      instanceId,
      displayName,
      accentColor,
      environment,
      enabled,
      config: effectiveConfig,
      onSessionInventory: (cwd, inventory) => reportInventory(cwd, v1Inventory(inventory)),
    }).pipe(
      Effect.mapError(
        (cause) =>
          new ProviderDriverError({
            driver: DRIVER_KIND,
            instanceId,
            detail: "Failed to build OpenCode orchestration adapter.",
            cause,
          }),
      ),
    );
    const openCode2Server = yield* OpenCode2Server.make({
      binaryPath: effectiveConfig.binaryPath,
      directory: host.paths.cwd,
      environment: processEnv,
    }).pipe(
      Effect.provideService(OpenCodeRuntime.OpenCodeRuntime, openCodeRuntime),
      Effect.provideService(
        OpenCode2Client.OpenCode2Client,
        yield* OpenCode2Client.make.pipe(Effect.provideService(HttpClient.HttpClient, httpClient)),
      ),
    );
    const orchestrationAdapter = selectOpenCodeRuntimeAdapter({
      probe: runtimeProbe,
      resolve: resolveRuntime,
      v1: openCodeV1Adapter,
      v2: yield* OpenCode2AdapterV2.make(
        instanceId,
        effectiveConfig.customModels,
        reportInventory,
      ).pipe(Effect.provideService(OpenCode2Server.OpenCode2Server, openCode2Server)),
    });
    const readProvider = (runtime: typeof runtimeProbe.refresh) =>
      checkOpenCodeProviderStatus(effectiveConfig, runtime, host.compatibility).pipe(
        Effect.annotateLogs({ providerInstanceId: instanceId }),
        Effect.annotateSpans({ providerInstanceId: instanceId }),
        Effect.flatMap((provider) =>
          Effect.gen(function* () {
            const inventory = yield* Ref.get(sessionInventory);
            return inventory === undefined
              ? { ...provider, modelsIncomplete: true }
              : {
                  ...provider,
                  ...inventory,
                  workspaceSnapshots: yield* Ref.get(workspaceSnapshots),
                };
          }),
        ),
        Effect.map(stampIdentity),
      );
    const snapshot = yield* makeManagedServerProvider({
      initialSnapshot: makePendingOpenCodeProvider(effectiveConfig).pipe(Effect.map(stampIdentity)),
      checkProvider: readProvider(runtimeProbe.refresh),
    });

    const loadWorkspaceInventory = Effect.fn("OpenCodeDriver.loadWorkspaceInventory")(function* (
      cwd: string,
    ) {
      const runtime = yield* resolveRuntime;
      if (runtime.generation === "v2") {
        return yield* openCode2Server.withConnection(({ client }) =>
          client.model.list({ location: { directory: cwd } }).pipe(
            // A cold OpenCode server may accept requests before providers finish loading.
            Effect.repeat({
              until: (list) => list.data.length > 0,
              schedule: Schedule.spaced("250 millis"),
            }),
            Effect.timeout("5 seconds"),
            Effect.flatMap((models) =>
              OpenCode2AdapterV2.readOpenCode2Inventory(
                client,
                cwd,
                effectiveConfig.customModels,
                models,
              ),
            ),
          ),
        );
      }
      const server = yield* openCodeRuntime.startOpenCodeServerProcess({
        binaryPath: effectiveConfig.binaryPath,
        directory: cwd,
        environment: processEnv,
      });
      const client = openCodeRuntime.createOpenCodeSdkClient({
        baseUrl: server.url,
        directory: cwd,
        ...(server.serverPassword !== undefined ? { serverPassword: server.serverPassword } : {}),
      });
      return v1Inventory(yield* openCodeRuntime.loadOpenCodeInventory(client));
    }, Effect.scoped);

    return {
      instanceId,
      driverKind: DRIVER_KIND,
      continuationIdentity,
      displayName,
      accentColor,
      enabled,
      snapshot,
      snapshotForCwd: (cwd) =>
        Effect.all([snapshot.getSnapshot, loadWorkspaceInventory(cwd)]).pipe(
          Effect.map(([machine, inventory]) => ({
            ...machine,
            workspaceModels: inventory.models,
            slashCommands: inventory.slashCommands,
            skills: inventory.skills,
          })),
          Effect.mapError(
            (cause) =>
              new ProviderDriverError({
                driver: DRIVER_KIND,
                instanceId,
                detail: "Could not read the OpenCode workspace catalog.",
                cause,
              }),
          ),
        ),
      orchestrationAdapter,
    } satisfies ProviderInstance;
  }),
};
