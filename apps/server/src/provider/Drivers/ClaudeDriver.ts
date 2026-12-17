import {
  ClaudeSettings,
  ProviderDriverKind,
  type ServerProviderWorkspaceSnapshot,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import { ChildProcessSpawner } from "effect/process";

import { makeClaudeTextGeneration } from "../../textGeneration/ClaudeTextGeneration.ts";
import * as ProviderHost from "@t3tools/provider-core/server/ProviderHost";
import * as ServerConfig from "../../config.ts";
import { expandHomePath } from "@t3tools/provider-core/server/pathExpansion";
import * as ProviderEventLoggers from "@t3tools/provider-core/server/ProviderEventLoggers";
import {
  createClaudeAdapterV2,
  resolveClaudeModeAvailability,
  type ClaudeAdapterV2DriverEnv,
} from "../../orchestration-v2/Adapters/ClaudeAdapterV2.ts";
import { ProviderDriverError } from "../Errors.ts";
import { claudeUsageReader } from "./claudeUsage.ts";
import {
  checkClaudeProviderStatus,
  makePendingClaudeProvider,
  probeClaudeCapabilities,
  type ClaudeSessionCapabilities,
} from "../ClaudeProvider.ts";
import { makeManagedServerProvider } from "@t3tools/provider-core/server/managedProvider";
import * as ModelCatalog from "@t3tools/provider-core/server/ModelCatalog";
import { resolveClaudeModelCatalog } from "../ClaudeModelCatalog.ts";
import {
  makeClaudeCodeModelRoutes,
  resolveClaudeModelSettingsKey,
} from "../ClaudeCodeModelRoutes.ts";
import {
  defaultProviderContinuationIdentity,
  type ProviderDriver,
  type ProviderInstance,
} from "@t3tools/provider-core/server/driver";
import { withInstanceIdentity } from "@t3tools/provider-core/server/instanceIdentity";
import {
  hasClaudeManagedMcpConfig,
  makeClaudeContinuationGroupKey,
  mergeClaudeProcessEnvironment,
  resolveClaudeHomePath,
} from "./ClaudeHome.ts";
import { discoverClaudeSkills } from "./ClaudeSkills.ts";
import * as HostProcess from "@t3tools/shared/HostProcess";
const decodeClaudeSettings = Schema.decodeSync(ClaudeSettings);

const DRIVER_KIND = ProviderDriverKind.make("claudeAgent");

export type ClaudeDriverEnv =
  | ClaudeAdapterV2DriverEnv
  | ProviderHost.ProviderHost
  | ChildProcessSpawner.ChildProcessSpawner
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | ModelCatalog.ModelCatalog
  | Path.Path
  | ProviderEventLoggers.ProviderEventLoggers
  | ServerConfig.ServerConfig;

export const ClaudeDriver: ProviderDriver<ClaudeSettings, ClaudeDriverEnv, Path.Path> = {
  driverKind: DRIVER_KIND,
  metadata: {
    displayName: "Claude",
    supportsMultipleInstances: true,
  },
  configSchema: ClaudeSettings,
  defaultConfig: (): ClaudeSettings => decodeClaudeSettings({}),
  usage: claudeUsageReader,
  create: Effect.fn("ClaudeDriver.create")(function* ({
    instanceId,
    displayName,
    accentColor,
    environment,
    enabled,
    config,
  }) {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    // The server cwd is $HOME in packaged desktop builds, and `claude`
    // wrappers that scope themselves to their cwd refuse to run there.
    const { stateDir } = yield* ServerConfig.ServerConfig;
    const catalogService = yield* ModelCatalog.ModelCatalog;
    const modelCatalog = catalogService
      .current(DRIVER_KIND)
      .pipe(Effect.map(resolveClaudeModelCatalog));
    const processEnv = yield* mergeClaudeProcessEnvironment(environment, process.env);
    const fallbackContinuationIdentity = defaultProviderContinuationIdentity({
      driverKind: DRIVER_KIND,
      instanceId,
    });
    const homeDirectory = yield* HostProcess.HomeDirectory;
    const effectiveConfig = {
      ...config,
      enabled,
      binaryPath: expandHomePath(config.binaryPath, homeDirectory),
    } satisfies ClaudeSettings;
    const continuationGroupKey = yield* makeClaudeContinuationGroupKey(effectiveConfig, processEnv);
    const configDir = yield* resolveClaudeHomePath(effectiveConfig, processEnv);
    const stampInstanceIdentity = withInstanceIdentity({
      instanceId,
      driverKind: DRIVER_KIND,
      displayName,
      accentColor,
      continuationGroupKey,
    });
    // Title runs refuse to start alongside an administrator's managed MCP servers.
    const managedMcpConfig = yield* hasClaudeManagedMcpConfig();
    const stampIdentity = (provider: Parameters<typeof stampInstanceIdentity>[0]) => ({
      ...stampInstanceIdentity(provider),
      ...(managedMcpConfig ? { supportsTextGeneration: false } : {}),
    });

    // The SDK's user source is the host's home, not a custom one; same rule as the adapter.
    const customHome =
      effectiveConfig.homePath.trim().length > 0 ||
      processEnv.CLAUDE_CONFIG_DIR !== (yield* HostProcess.Environment).CLAUDE_CONFIG_DIR;
    // Only a session can report the aliases that its backend accepts.
    const modelRoutes = yield* makeClaudeCodeModelRoutes((cwd) =>
      resolveClaudeModelSettingsKey(
        customHome ? ["project", "local"] : ["user", "project", "local"],
        cwd,
      ).pipe(
        Effect.provideService(FileSystem.FileSystem, fileSystem),
        Effect.provideService(Path.Path, path),
      ),
    );
    const sessionCapabilities = yield* Ref.make<ClaudeSessionCapabilities | undefined>(undefined);
    const workspaceSnapshots = yield* Ref.make<ReadonlyArray<ServerProviderWorkspaceSnapshot>>([]);
    const instructionSources = new Map<string, readonly string[]>();
    const orchestrationAdapter = yield* createClaudeAdapterV2(
      {
        instanceId,
        displayName,
        accentColor,
        environment,
        enabled,
        config,
      },
      {
        onUsageLimits: (update) => snapshot.applyUsageLimits(update),
        onInstructionSources: (cwd, files) => instructionSources.set(cwd, files),
        onSessionInit: Effect.fn("ClaudeDriver.onSessionInit")(
          function* (cwd, capabilities, version) {
            if (capabilities === undefined) return;
            yield* modelRoutes.record(cwd, capabilities.models ?? []);
            yield* Ref.set(sessionCapabilities, capabilities);
            const skills = yield* discoverClaudeSkills(effectiveConfig, cwd, processEnv).pipe(
              Effect.provideService(FileSystem.FileSystem, fileSystem),
              Effect.provideService(Path.Path, path),
              Effect.provideService(HostProcess.HomeDirectory, homeDirectory),
            );
            const checkedAt = DateTime.formatIso(yield* DateTime.now);
            yield* Ref.update(workspaceSnapshots, (previous) =>
              [
                ...previous.filter((entry) => entry.cwd !== cwd),
                { cwd, checkedAt, slashCommands: capabilities.slashCommands, skills },
              ].slice(-16),
            );
            yield* snapshot.applySession(readProvider(version));
          },
        ),
        modelCatalog,
        routeModelCatalog: modelRoutes.route,
      },
    ).pipe(
      Effect.mapError(
        (cause) =>
          new ProviderDriverError({
            driver: DRIVER_KIND,
            instanceId,
            detail: "Failed to build Claude orchestration adapter.",
            cause,
          }),
      ),
    );
    const textGeneration = yield* makeClaudeTextGeneration(
      effectiveConfig,
      processEnv,
      modelCatalog,
      modelRoutes.route,
    );

    const readProvider = Effect.fn("ClaudeDriver.readProvider")(
      function* (sessionVersion: string | null | undefined) {
        yield* modelRoutes.beginProbe;
        const catalog = yield* modelCatalog;
        const provider = yield* checkClaudeProviderStatus(
          effectiveConfig,
          yield* Ref.get(sessionCapabilities),
          processEnv,
          stateDir,
          catalog,
          sessionVersion,
        );
        return stampIdentity({
          ...provider,
          workspaceSnapshots: yield* Ref.get(workspaceSnapshots),
        });
      },
      Effect.ensuring(modelRoutes.settle),
      Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
      Effect.provideService(FileSystem.FileSystem, fileSystem),
      Effect.provideService(Path.Path, path),
    );

    const snapshot = yield* makeManagedServerProvider({
      initialSnapshot: modelCatalog.pipe(
        Effect.flatMap((catalog) => makePendingClaudeProvider(effectiveConfig, catalog)),
        Effect.map(stampIdentity),
      ),
      checkProvider: readProvider(undefined),
    });

    return {
      instanceId,
      driverKind: DRIVER_KIND,
      continuationIdentity: {
        ...fallbackContinuationIdentity,
        continuationKey: continuationGroupKey,
      },
      displayName,
      accentColor,
      enabled,
      snapshot,
      snapshotForCwd: Effect.fn("ClaudeDriver.snapshotForCwd")(
        function* (cwd: string) {
          const machine = yield* snapshot.getSnapshot;
          const capabilities = yield* probeClaudeCapabilities(
            effectiveConfig,
            processEnv,
            cwd,
            managedMcpConfig,
          );
          yield* modelRoutes.record(cwd, capabilities.models ?? []);
          const scoped = yield* checkClaudeProviderStatus(
            effectiveConfig,
            capabilities,
            processEnv,
            cwd,
            yield* modelCatalog,
            machine.version,
          );
          return {
            ...machine,
            workspaceModels: scoped.models,
            slashCommands: scoped.slashCommands,
          };
        },
        Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
        Effect.provideService(FileSystem.FileSystem, fileSystem),
        Effect.provideService(Path.Path, path),
        Effect.provideService(HostProcess.HomeDirectory, homeDirectory),
        Effect.mapError(
          (cause) =>
            new ProviderDriverError({
              driver: DRIVER_KIND,
              instanceId,
              detail: "Could not read the Claude workspace catalog.",
              cause,
            }),
        ),
      ),
      instructionSourcesForCwd: (cwd) => instructionSources.get(cwd),
      // Unreadable settings report no limit; the thread's own notice covers a refused mode.
      runtimeModeLimitsForCwd: (cwd: string) =>
        resolveClaudeModeAvailability({
          settings: effectiveConfig,
          homePath: configDir,
          customHome,
          cwd,
          fileSystem,
          path,
        }).pipe(
          Effect.map((availability) =>
            availability.autoDisabledBy === undefined
              ? []
              : [{ mode: "auto" as const, reason: availability.autoDisabledBy }],
          ),
          Effect.orElseSucceed(() => []),
          Effect.provideService(HostProcess.HomeDirectory, homeDirectory),
        ),
      orchestrationAdapter,
      textGeneration,
    } satisfies ProviderInstance;
  }),
};
