// User-wide ~/.pi/agent state makes continuation identity use default instance grouping.
import {
  ProviderDriverKind,
  type ServerProvider,
  type ServerProviderWorkspaceSnapshot,
} from "@t3tools/contracts";
import { PiSettings } from "../settings.ts";
import * as Effect from "effect/Effect";
import * as DateTime from "effect/DateTime";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import * as ProviderHost from "@t3tools/provider-core/server/ProviderHost";
import { piUsageReader } from "./usage.ts";
import { makePiTextGeneration } from "./textGeneration.ts";
import { PiAdapterV2Driver, type PiAdapterV2DriverEnv } from "./adapter.ts";
import { ProviderDriverError } from "@t3tools/provider-core/server/errors";
import {
  buildInitialPiProviderSnapshot,
  checkPiProviderStatus,
  piInventoryCatalog,
  readPiInventory,
  type PiSessionInventory,
} from "./status.ts";
import { makeManagedServerProvider } from "@t3tools/provider-core/server/managedProvider";
import {
  defaultProviderContinuationIdentity,
  type ProviderDriver,
  type ProviderInstance,
} from "@t3tools/provider-core/server/driver";
import type { ServerProviderDraft } from "@t3tools/provider-core/server/snapshotProbe";
import { mergeProviderInstanceEnvironment } from "@t3tools/provider-core/server/instanceEnvironment";

const decodePiSettings = Schema.decodeSync(PiSettings);

const DRIVER_KIND = ProviderDriverKind.make("pi");
export type PiDriverEnv =
  | PiAdapterV2DriverEnv
  | ProviderHost.ProviderHost
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path;

const withInstanceIdentity =
  (input: {
    readonly instanceId: ProviderInstance["instanceId"];
    readonly displayName: string | undefined;
    readonly accentColor: string | undefined;
    readonly continuationGroupKey: string;
  }) =>
  (snapshot: ServerProviderDraft): ServerProvider => ({
    ...snapshot,
    instanceId: input.instanceId,
    driver: DRIVER_KIND,
    ...(input.displayName ? { displayName: input.displayName } : {}),
    ...(input.accentColor ? { accentColor: input.accentColor } : {}),
    continuation: { groupKey: input.continuationGroupKey },
  });

export const PiDriver: ProviderDriver<PiSettings, PiDriverEnv, Path.Path> = {
  driverKind: DRIVER_KIND,
  metadata: {
    displayName: "Pi",
    supportsMultipleInstances: true,
  },
  usage: piUsageReader,
  configSchema: PiSettings,
  defaultConfig: (): PiSettings => decodePiSettings({}),
  create: Effect.fn("PiDriver.create")(function* ({
    instanceId,
    displayName,
    accentColor,
    environment,
    enabled,
    config,
  }) {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const host = yield* ProviderHost.ProviderHost;
    const processEnv = yield* mergeProviderInstanceEnvironment(environment);
    const continuationIdentity = defaultProviderContinuationIdentity({
      driverKind: DRIVER_KIND,
      instanceId,
    });
    const stampIdentity = withInstanceIdentity({
      instanceId,
      displayName,
      accentColor,
      continuationGroupKey: continuationIdentity.continuationKey,
    });
    const effectiveConfig = { ...config, enabled } satisfies PiSettings;
    const sessionInventory = yield* Ref.make<PiSessionInventory | undefined>(undefined);
    const workspaceSnapshots = yield* Ref.make<ReadonlyArray<ServerProviderWorkspaceSnapshot>>([]);
    const orchestrationAdapter = yield* PiAdapterV2Driver.create({
      instanceId,
      displayName,
      accentColor,
      environment,
      enabled,
      config,
      onSessionInventory: Effect.fn("PiDriver.reportInventory")(function* (cwd, inventory) {
        yield* Ref.set(sessionInventory, inventory);
        const checkedAt = DateTime.formatIso(yield* DateTime.now);
        const catalog = piInventoryCatalog(effectiveConfig, inventory);
        yield* Ref.update(workspaceSnapshots, (snapshots) =>
          [...snapshots.filter((entry) => entry.cwd !== cwd), { cwd, checkedAt, ...catalog }].slice(
            -16,
          ),
        );
        yield* snapshot.applySession(
          Effect.gen(function* () {
            const {
              message: _message,
              modelsIncomplete: _incomplete,
              ...current
            } = yield* snapshot.getSnapshot;
            return {
              ...current,
              checkedAt,
              ...catalog,
              status: "ready" as const,
              installed: true,
              workspaceSnapshots: yield* Ref.get(workspaceSnapshots),
            };
          }),
        );
      }),
    }).pipe(
      Effect.mapError(
        (cause) =>
          new ProviderDriverError({
            driver: DRIVER_KIND,
            instanceId,
            detail: "Failed to build Pi orchestration adapter.",
            cause,
          }),
      ),
    );
    const textGeneration = yield* makePiTextGeneration(
      effectiveConfig,
      processEnv,
      host.compatibility,
    );

    const checkProvider = checkPiProviderStatus(
      effectiveConfig,
      processEnv,
      host.compatibility,
    ).pipe(
      Effect.flatMap((provider) =>
        Effect.gen(function* () {
          const inventory = yield* Ref.get(sessionInventory);
          return inventory === undefined
            ? { ...provider, modelsIncomplete: true }
            : {
                ...provider,
                ...piInventoryCatalog(effectiveConfig, inventory),
                workspaceSnapshots: yield* Ref.get(workspaceSnapshots),
              };
        }),
      ),
      Effect.map(stampIdentity),
      Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
    );

    const snapshot = yield* makeManagedServerProvider({
      initialSnapshot: buildInitialPiProviderSnapshot(effectiveConfig).pipe(
        Effect.map(stampIdentity),
      ),
      checkProvider,
    });

    return {
      instanceId,
      driverKind: DRIVER_KIND,
      continuationIdentity,
      displayName,
      accentColor,
      enabled,
      snapshot,
      snapshotForCwd: (cwd) =>
        Effect.all([
          snapshot.getSnapshot,
          readPiInventory(effectiveConfig, processEnv, cwd).pipe(
            Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
          ),
        ]).pipe(
          Effect.map(([machine, inventory]) => ({
            ...machine,
            workspaceModels: inventory.models,
            skills: inventory.skills,
            slashCommands: inventory.slashCommands,
          })),
          Effect.mapError(
            (cause) =>
              new ProviderDriverError({
                driver: DRIVER_KIND,
                instanceId,
                detail: "Could not read the Pi workspace catalog.",
                cause,
              }),
          ),
        ),
      orchestrationAdapter,
      textGeneration,
    } satisfies ProviderInstance;
  }),
};
