import {
  CodexSettings,
  ProviderDriverKind,
  type ServerProviderWorkspaceSnapshot,
} from "@t3tools/contracts";
import * as Digest from "effect/crypto/Digest";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Ref from "effect/Ref";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import { ChildProcessSpawner } from "effect/process";

import type * as CodexUsageHistory from "../../usage/CodexUsageHistory.ts";
import { makeCodexTextGeneration } from "../../textGeneration/CodexTextGeneration.ts";
import * as ProviderHost from "@t3tools/provider-core/server/ProviderHost";
import * as ServerConfig from "../../config.ts";
import { expandHomePath } from "@t3tools/provider-core/server/pathExpansion";
import * as ProviderEventLoggers from "@t3tools/provider-core/server/ProviderEventLoggers";
import {
  createCodexAdapterV2,
  type CodexAdapterV2DriverEnv,
} from "../../orchestration-v2/Adapters/CodexAdapterV2.ts";
import { ProviderDriverError } from "../Errors.ts";
import {
  checkCodexProviderStatus,
  type CodexSessionCatalog,
  makePendingCodexProvider,
  readCodexWorkspaceCatalog,
} from "../CodexProvider.ts";
import { resolveCodexLaunchArgs } from "../codexLaunchArgs.ts";
import { makeManagedServerProvider } from "@t3tools/provider-core/server/managedProvider";
import * as ModelCatalog from "@t3tools/provider-core/server/ModelCatalog";
import { applyCodexModelCatalog } from "../codexModelCatalog.ts";
import type { ProviderDriver, ProviderInstance } from "@t3tools/provider-core/server/driver";
import { withInstanceIdentity } from "@t3tools/provider-core/server/instanceIdentity";
import { mergeProviderInstanceEnvironment } from "@t3tools/provider-core/server/instanceEnvironment";
import {
  codexContinuationIdentity,
  codexHomeLaunchArgs,
  materializeCodexShadowHome,
  resolveCodexHomeLayout,
} from "./CodexHomeLayout.ts";
import { codexUsageReader } from "./codexUsage.ts";
import * as ServerEnvironment from "../../environment/ServerEnvironment.ts";
import * as HostProcess from "@t3tools/shared/HostProcess";
const decodeCodexSettings = Schema.decodeSync(CodexSettings);

const DRIVER_KIND = ProviderDriverKind.make("codex");
export type CodexDriverEnv =
  | CodexAdapterV2DriverEnv
  | ProviderHost.ProviderHost
  | ChildProcessSpawner.ChildProcessSpawner
  | Digest.Digest
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | ModelCatalog.ModelCatalog
  | Path.Path
  | ProviderEventLoggers.ProviderEventLoggers
  | ServerConfig.ServerConfig
  | ServerEnvironment.ServerEnvironmentIdentity;

export const CodexDriver: ProviderDriver<
  CodexSettings,
  CodexDriverEnv,
  Path.Path | CodexUsageHistory.CodexUsageHistory
> = {
  driverKind: DRIVER_KIND,
  metadata: {
    displayName: "Codex",
    supportsMultipleInstances: true,
  },
  configSchema: CodexSettings,
  defaultConfig: (): CodexSettings => decodeCodexSettings({}),
  usage: codexUsageReader,
  create: Effect.fn("CodexDriver.create")(function* ({
    instanceId,
    displayName,
    accentColor,
    environment,
    enabled,
    config,
  }) {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const fileSystem = yield* FileSystem.FileSystem;
    const pathService = yield* Path.Path;
    const host = yield* ProviderHost.ProviderHost;
    const modelCatalog = yield* ModelCatalog.ModelCatalog;
    const currentCatalog = modelCatalog.current(DRIVER_KIND);
    const processEnv = yield* mergeProviderInstanceEnvironment(
      environment,
      yield* HostProcess.Environment,
    );
    const environmentHome = processEnv.CODEX_HOME;
    const homeConfig =
      !config.homePath.trim() && environmentHome?.trim()
        ? { ...config, homePath: environmentHome }
        : config;
    const homeLayout = yield* resolveCodexHomeLayout(homeConfig);
    const continuationIdentity = codexContinuationIdentity(homeLayout);
    const stampInstance = withInstanceIdentity({
      instanceId,
      driverKind: DRIVER_KIND,
      displayName,
      accentColor,
      continuationGroupKey: continuationIdentity.continuationKey,
    });
    const stampIdentity: typeof stampInstance = (draft) => ({
      ...stampInstance(draft),
      // The vendor installer puts `codex` on PATH, so it cannot fill a custom binary path.
    });
    yield* materializeCodexShadowHome(homeLayout).pipe(
      Effect.mapError(
        (cause) =>
          new ProviderDriverError({
            driver: DRIVER_KIND,
            instanceId,
            detail: cause.message,
            cause,
          }),
      ),
    );
    const effectiveConfig = {
      ...config,
      enabled,
      binaryPath: expandHomePath(config.binaryPath, yield* HostProcess.HomeDirectory),
      homePath: homeLayout.effectiveHomePath ?? "",
      launchArgs: codexHomeLaunchArgs(pathService, homeLayout, config.launchArgs),
    } satisfies CodexSettings;
    const sessionCatalog = yield* Ref.make<CodexSessionCatalog | undefined>(undefined);
    const workspaceSnapshots = yield* Ref.make<ReadonlyArray<ServerProviderWorkspaceSnapshot>>([]);
    const instructionSources = new Map<string, readonly string[]>();
    const orchestrationAdapter = yield* createCodexAdapterV2(
      {
        instanceId,
        displayName,
        accentColor,
        environment,
        enabled,
        config: homeConfig,
      },
      {
        onUsageLimits: (update) => snapshot.applyUsageLimits(update),
        onInstructionSources: (cwd, files) => instructionSources.set(cwd, files),
        onSessionCatalog: Effect.fn("CodexDriver.onSessionCatalog")(
          function* (cwd, reported, version) {
            yield* Ref.set(sessionCatalog, reported);
            const checkedAt = DateTime.formatIso(yield* DateTime.now);
            const { slashCommands } = yield* snapshot.getSnapshot;
            yield* Ref.update(workspaceSnapshots, (previous) =>
              [
                ...previous.filter((entry) => entry.cwd !== cwd),
                { cwd, checkedAt, slashCommands, skills: reported.skills },
              ].slice(-16),
            );
            yield* snapshot.applySession(readProvider(version));
          },
        ),
        models: Effect.suspend(() => snapshot.getSnapshot).pipe(
          Effect.map((value) => value.models),
        ),
        compatibility: (version) => host.compatibility(DRIVER_KIND, version),
      },
    ).pipe(
      Effect.mapError(
        (cause) =>
          new ProviderDriverError({
            driver: DRIVER_KIND,
            instanceId,
            detail: "Failed to build Codex orchestration adapter.",
            cause,
          }),
      ),
    );

    const readProvider = Effect.fn("CodexDriver.readProvider")(
      function* (sessionVersion: string | null | undefined, workspace?: CodexSessionCatalog) {
        const catalog = yield* currentCatalog;
        const draft = yield* checkCodexProviderStatus(
          effectiveConfig,
          processEnv,
          catalog,
          workspace ?? (yield* Ref.get(sessionCatalog)),
          sessionVersion,
        );
        return stampIdentity(
          applyCodexModelCatalog(
            { ...draft, workspaceSnapshots: yield* Ref.get(workspaceSnapshots) },
            catalog,
          ),
        );
      },
      Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
      Effect.provideService(FileSystem.FileSystem, fileSystem),
      Effect.provideService(Path.Path, pathService),
    );
    const snapshot = yield* makeManagedServerProvider({
      initialSnapshot: currentCatalog.pipe(
        Effect.flatMap((catalog) => makePendingCodexProvider(effectiveConfig, catalog)),
        Effect.map(stampIdentity),
      ),
      checkProvider: readProvider(undefined),
    });
    const textGeneration = yield* makeCodexTextGeneration(
      effectiveConfig,
      processEnv,
      snapshot.getSnapshot,
    );
    return {
      instanceId,
      driverKind: DRIVER_KIND,
      continuationIdentity,
      displayName,
      accentColor,
      enabled,
      snapshot,
      snapshotForCwd: Effect.fn("CodexDriver.snapshotForCwd")(
        function* (cwd: string) {
          const machine = yield* snapshot.getSnapshot;
          const catalog = yield* readCodexWorkspaceCatalog({
            binaryPath: effectiveConfig.binaryPath || "codex",
            homePath: effectiveConfig.homePath,
            launchArgs: resolveCodexLaunchArgs(effectiveConfig.launchArgs, processEnv),
            environment: processEnv,
            cwd,
          });
          const scoped = yield* readProvider(machine.version, catalog);
          return { ...scoped, skills: catalog.skills, workspaceModels: scoped.models };
        },
        Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
        Effect.mapError(
          (cause) =>
            new ProviderDriverError({
              driver: DRIVER_KIND,
              instanceId,
              detail: "Could not read the Codex workspace catalog.",
              cause,
            }),
        ),
      ),
      instructionSourcesForCwd: (cwd) => instructionSources.get(cwd),
      orchestrationAdapter,
      textGeneration,
    } satisfies ProviderInstance;
  }),
};
