import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import { ProviderInstanceId } from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as McpProviderSessions from "@t3tools/provider-core/server/McpProviderSessions";
import * as IdAllocator from "@t3tools/provider-core/server/IdAllocator";
import * as ProviderEventLoggers from "@t3tools/provider-core/server/ProviderEventLoggers";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { FetchHttpClient } from "effect/http";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as ServerSecretStore from "../../auth/ServerSecretStore.ts";
import * as BackgroundPolicy from "../../background/BackgroundPolicy.ts";
import * as ServerConfig from "../../config.ts";
import * as ServerSettings from "../../serverSettings.ts";
import * as AntigravityInstallation from "../AntigravityInstallation.ts";
import * as ModelManifest from "../ModelManifest.ts";
import * as ProviderHostLive from "../ProviderHostLive.ts";
import { AntigravityDriver } from "./AntigravityDriver.ts";

const dependencies = ServerConfig.layerTest(process.cwd(), {
  prefix: "t3-antigravity-runtime-health-",
}).pipe(
  Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, FetchHttpClient.layer)),
  Layer.provideMerge(ServerSettings.layerTest()),
  Layer.provideMerge(
    Layer.mock(BackgroundPolicy.BackgroundPolicy)({
      shouldRunScopeWork: () => Effect.succeed(false),
    }),
  ),
  Layer.provideMerge(
    Layer.succeed(
      ProviderEventLoggers.ProviderEventLoggers,
      ProviderEventLoggers.NoOpProviderEventLoggers,
    ),
  ),
  Layer.provideMerge(ModelManifest.layerModelCatalog),
  Layer.provideMerge(IdAllocator.layer),
  Layer.provideMerge(McpProviderSessions.layer),
);
const layerTest = ProviderHostLive.layer.pipe(
  Layer.provideMerge(ServerSecretStore.layer),
  Layer.provideMerge(dependencies),
);
const windowsHost = HostProcess.Platform.defaultValue() === "win32";
const shellQuote = (value: string) => `'${value.replaceAll("'", `'"'"'`)}'`;

const makeHarness = Effect.fn("AntigravityRuntimeHealthTest.makeHarness")(function* (
  source: "path" | "override",
  symlink: boolean,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "t3-antigravity-executable-" });
  const executable = path.join(root, "agy");
  const target = path.join(root, "runtime");
  const versionFile = path.join(root, "version");
  const writeRuntime = (file: string, version: string) =>
    fs
      .writeFileString(
        file,
        [
          "#!/bin/sh",
          `[ "$1" = "--version" ] || exit 2`,
          `printf '%s\n' ${version === "variable" ? `"$(cat ${shellQuote(versionFile)})"` : shellQuote(version)}`,
          "",
        ].join("\n"),
      )
      .pipe(Effect.andThen(fs.chmod(file, 0o755)));
  const initialTarget = symlink ? path.join(root, "original-runtime") : executable;
  yield* writeRuntime(initialTarget, "variable");
  yield* fs.writeFileString(versionFile, "1.5.12");
  if (symlink) yield* fs.symlink(initialTarget, executable);

  const launches: ReadonlyArray<unknown>[] = [];
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const installation = yield* AntigravityInstallation.makeAntigravityInstallation({
    baseDir: root,
  }).pipe(
    Effect.provideService(
      ChildProcessSpawner.ChildProcessSpawner,
      ChildProcessSpawner.make((command) => {
        if (command._tag === "StandardCommand") launches.push(command.args);
        return spawner.spawn(command);
      }),
    ),
  );
  const instance = yield* AntigravityDriver.create({
    instanceId: ProviderInstanceId.make(path.basename(root)),
    displayName: "Antigravity",
    enabled: true,
    config: {
      ...AntigravityDriver.defaultConfig(),
      ...(source === "override" ? { binaryPath: executable } : {}),
    },
    environment: [
      { name: "PATH", value: `${root}:/usr/bin:/bin`, sensitive: false },
      { name: "T3_ACP_ANTIGRAVITY", value: "1", sensitive: false },
    ],
  }).pipe(
    Effect.provideService(AntigravityInstallation.AntigravityInstallation, installation),
    Effect.provideService(HostProcess.HomeDirectory, root),
  );
  return {
    fs,
    executable,
    target,
    versionFile,
    writeRuntime,
    launches,
    check: instance.snapshot.refresh,
    instance,
    root,
  };
});

it.layer(layerTest)("external Antigravity runtime health", (it) => {
  it.effect.skipIf(windowsHost)(
    "runs only --version and detects an override symlink retarget",
    () =>
      Effect.gen(function* () {
        const h = yield* makeHarness("override", true);
        expect(yield* h.check).toMatchObject({
          status: "ready",
          version: "1.5.12",
          auth: { status: "unknown" },
        });
        expect(h.launches).toEqual([["--version"]]);
        yield* h.writeRuntime(h.target, "1.5.0");
        yield* h.fs.remove(h.executable);
        yield* h.fs.symlink(h.target, h.executable);
        expect(yield* h.check).toMatchObject({ status: "error", version: "1.5.0" });
        yield* h.writeRuntime(h.target, "1.5.12");
        expect(yield* h.check).toMatchObject({ status: "ready", version: "1.5.12" });
        expect(h.launches.every((args) => args.length === 1 && args[0] === "--version")).toBe(true);
      }),
  );

  it.effect.skipIf(windowsHost)(
    "reports error for an incompatible PATH agy and recovers after an in-place upgrade",
    () =>
      Effect.gen(function* () {
        const h = yield* makeHarness("path", false);
        expect(yield* h.check).toMatchObject({ status: "ready", version: "1.5.12" });
        yield* h.writeRuntime(h.executable, "1.5.0");
        expect(yield* h.check).toMatchObject({ status: "error", version: "1.5.0" });
        yield* h.writeRuntime(h.executable, "1.5.12");
        expect(yield* h.check).toMatchObject({ status: "ready", version: "1.5.12" });
      }),
  );
});
