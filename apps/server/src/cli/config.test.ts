// @effect-diagnostics nodeBuiltinImport:off
import * as NodeChildProcess from "node:child_process";
import * as NodeEvents from "node:events";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { assert, expect, it } from "@effect/vitest";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { Command } from "effect/cli";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import * as NetService from "@t3tools/shared/Net";
import { DEFAULT_SIGNAL_EXPORT } from "@t3tools/shared/observability";
import * as OtelEnvironment from "@t3tools/shared/otelEnvironment";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { deriveServerPaths } from "../config.ts";
import * as ProcessRunner from "../processRunner.ts";
import { acquireServerOwnership } from "../serverOwnership.ts";
import { resolveLocalOrigin } from "../startupAccess.ts";
import { resolveServerConfig, sharedServerCommandFlags } from "./config.ts";

const deriveExplicitServerPaths = (baseDir: string, devUrl: URL | undefined) =>
  deriveServerPaths(baseDir, devUrl, { baseDirIsExplicit: true });

const encodeUnknownJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

const liveProcess = Effect.acquireRelease(
  Effect.promise(async () => {
    const child = NodeChildProcess.spawn(process.execPath, ["-e", "process.stdin.resume()"], {
      stdio: ["pipe", "ignore", "ignore"],
    });
    await NodeEvents.EventEmitter.once(child, "spawn");
    return child;
  }),
  (child) =>
    Effect.promise(async () => {
      const exited = NodeEvents.EventEmitter.once(child, "exit");
      child.kill();
      await exited;
    }),
);

const setProcessEnvironment = (env: Record<string, string>) => {
  const previous = Object.entries(env).map(([key]) => [key, process.env[key]] as const);
  Object.assign(process.env, env);
  return () => {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
};

it.layer(NodeServices.layer)("cli config resolution", (it) => {
  const defaultObservabilityConfig = {
    traceMinLevel: "Info",
    traceTimingEnabled: true,
    traceBatchWindowMs: 1_000,
    traceMaxBytes: 10 * 1024 * 1024,
    traceMaxFiles: 10,
    otlpTracesUrl: undefined,
    otlpMetricsUrl: undefined,
    otlpLogsUrl: undefined,
    otlpTracesExport: DEFAULT_SIGNAL_EXPORT,
    otlpMetricsExport: DEFAULT_SIGNAL_EXPORT,
    otlpLogsExport: DEFAULT_SIGNAL_EXPORT,
    otelEnvironment: OtelEnvironment.none,
    devAllowedOrigins: [],
  } as const;

  it.effect("keeps stale records and supervised startup out of the manual launch preflight", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "t3-cli-preflight-" });
      const child = yield* liveProcess;
      assert(child.pid !== undefined);
      for (const [name, pid, rejectRunningServer] of [
        ["stale", 2_147_483_647, true],
        ["own-pid", process.pid, true],
        ["serve", child.pid, false],
      ] as const) {
        const baseDir = path.join(root, name);
        const stateDir = path.join(baseDir, "userdata");
        yield* fs.makeDirectory(stateDir, { recursive: true });
        yield* fs.writeFileString(
          path.join(stateDir, "server-runtime.json"),
          yield* encodeUnknownJson({
            version: 1,
            pid,
            port: 3737,
            origin: "http://127.0.0.1:3737",
            startedAt: "2026-10-01T00:00:00.000Z",
          }),
        );
        const cwd = path.join(root, `${name}-project`);
        const configResult = yield* resolveServerConfig(
          {
            ...minimalWebFlags(baseDir),
            port: Option.some(8788),
            cwd: Option.some(cwd),
          },
          Option.none(),
          { rejectRunningServer },
        ).pipe(
          Effect.provide(
            Layer.merge(
              NetService.layer,
              ConfigProvider.layer(ConfigProvider.fromEnv({ env: {} })),
            ),
          ),
          Effect.result,
        );
        assert(Result.isSuccess(configResult));
        expect(configResult.success.cwd).toBe(cwd);
        expect(yield* fs.exists(cwd)).toBe(true);
      }
    }),
  );

  const acquireOwnership = (baseDir: string) =>
    acquireServerOwnership(NodePath.join(baseDir, "userdata", "server-runtime.json")).pipe(
      Effect.provide(Layer.merge(ProcessRunner.layer, NodeCrypto.layer)),
      Effect.provideService(HostProcess.HomeDirectory, baseDir),
      Effect.provideService(HostProcess.Environment, {}),
    );

  const resolveManualWebLaunch = (baseDir: string, cwd: string) =>
    resolveServerConfig({ ...minimalWebFlags(baseDir), cwd: Option.some(cwd) }, Option.none(), {
      rejectRunningServer: true,
    }).pipe(
      Effect.provide(
        Layer.merge(NetService.layer, ConfigProvider.layer(ConfigProvider.fromEnv({ env: {} }))),
      ),
      Effect.mapError(String),
      Effect.result,
    );

  it.effect("refuses a manual web launch while a lock-aware server owns the z3code home", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "t3-cli-preflight-live-" });
      const child = yield* liveProcess;
      assert(child.pid !== undefined);
      const owner = yield* acquireOwnership(baseDir);
      yield* owner.publish({
        version: 1,
        pid: child.pid,
        port: 3737,
        origin: "http://127.0.0.1:3737",
        startedAt: "2026-10-01T00:00:00.000Z",
      });
      const cwd = path.join(baseDir, "project");
      const result = yield* resolveManualWebLaunch(baseDir, cwd);
      assert(Result.isFailure(result));
      expect(result.failure).toContain("A z3code server is already running");
      expect(result.failure).toContain(`pid ${child.pid}`);
      expect(yield* fs.exists(cwd)).toBe(false);
    }),
  );

  it.effect(
    "allows a manual web launch when a lock-aware record's PID was reused by an unrelated process",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "t3-cli-preflight-reused-" });
        const child = yield* liveProcess;
        assert(child.pid !== undefined);
        // The killed server's lock file stays behind, released.
        yield* Effect.scoped(acquireOwnership(baseDir));
        yield* fs.writeFileString(
          path.join(baseDir, "userdata", "server-runtime.json"),
          yield* encodeUnknownJson({
            version: 1,
            pid: child.pid,
            ownerId: "4ec9f94a-0000-4000-8000-000000000000",
            port: 3737,
            origin: "http://127.0.0.1:3737",
            startedAt: "2026-10-01T00:00:00.000Z",
          }),
        );
        const cwd = path.join(baseDir, "project");
        const result = yield* resolveManualWebLaunch(baseDir, cwd);
        expect(result).toEqual(Result.succeed(expect.objectContaining({ cwd })));
      }),
  );

  it.effect("does not expose an invalid reusable auth token", () =>
    Effect.gen(function* () {
      const secret = "short-secret";
      const baseDir = yield* FileSystem.FileSystem.pipe(
        Effect.flatMap((fs) => fs.makeTempDirectoryScoped({ prefix: "t3-cli-dev-auth-invalid-" })),
      );
      const flags = {
        port: Option.some(8788),
        host: Option.none<string>(),
        baseDir: Option.some(baseDir),
        cwd: Option.none<string>(),
        devUrl: Option.some(new URL("http://127.0.0.1:5173")),
        noBrowser: Option.none<boolean>(),
        autoBootstrapProjectFromCwd: Option.none<boolean>(),
        logWebSocketEvents: Option.none<boolean>(),
        lan: Option.none<boolean>(),
      };
      const layerConfig = ConfigProvider.layer(
        ConfigProvider.fromEnv({ env: { Z3CODE_DEV_AUTH_TOKEN: secret } }),
      );
      const error = yield* resolveServerConfig(flags, Option.none()).pipe(
        Effect.provide(Layer.mergeAll(layerConfig, NetService.layer)),
        Effect.flip,
      );
      const staticWeb = yield* resolveServerConfig(
        { ...flags, devUrl: Option.none() },
        Option.none(),
      ).pipe(Effect.provide(Layer.mergeAll(layerConfig, NetService.layer)));

      expect(String(error)).not.toContain(secret);
      const serialized = yield* encodeUnknownJson(error);
      expect(serialized).not.toContain(secret);
      expect(staticWeb.devAuthToken).toBeUndefined();
    }),
  );

  it.effect("prefers explicit flags to environment values", () =>
    Effect.gen(function* () {
      const { join } = yield* Path.Path;
      const baseDir = join(NodeOS.tmpdir(), "t3-cli-config-env-wins");
      const derivedPaths = yield* deriveExplicitServerPaths(
        baseDir,
        new URL("http://127.0.0.1:4173"),
      );

      const resolved = yield* resolveServerConfig(
        {
          port: Option.some(8788),
          host: Option.some("127.0.0.1"),
          baseDir: Option.none(),
          cwd: Option.none(),
          devUrl: Option.some(new URL("http://127.0.0.1:4173")),
          noBrowser: Option.none(),
          autoBootstrapProjectFromCwd: Option.none(),
          logWebSocketEvents: Option.none(),
          lan: Option.none(),
        },
        Option.some("Debug"),
      ).pipe(
        Effect.provide(
          Layer.mergeAll(
            ConfigProvider.layer(
              ConfigProvider.fromEnv({
                env: {
                  Z3CODE_HOME: baseDir,
                  Z3CODE_PORT: "4888",
                  Z3CODE_NO_BROWSER: "true",
                  Z3CODE_AUTO_BOOTSTRAP_PROJECT_FROM_CWD: "true",
                  Z3CODE_LOG_WS_EVENTS: "true",
                },
              }),
            ),
            NetService.layer,
          ),
        ),
      );

      expect(resolved).toEqual({
        logLevel: "Debug",
        ...defaultObservabilityConfig,
        port: 8788,
        cwd: process.cwd(),
        baseDir,
        ...derivedPaths,
        host: "127.0.0.1",
        staticDir: undefined,
        devUrl: new URL("http://127.0.0.1:4173"),
        noBrowser: true,
        startupPresentation: "browser",
        autoBootstrapProjectFromCwd: true,
        logWebSocketEvents: true,
      });
    }),
  );

  it.effect("forces noBrowser and disables auto-bootstrap for headless startup presentation", () =>
    Effect.gen(function* () {
      const { join } = yield* Path.Path;
      const baseDir = join(NodeOS.tmpdir(), "t3-cli-config-headless-base");
      const derivedPaths = yield* deriveExplicitServerPaths(baseDir, undefined);

      const resolved = yield* resolveServerConfig(
        {
          port: Option.some(3737),
          host: Option.none(),
          baseDir: Option.some(baseDir),
          cwd: Option.none(),
          devUrl: Option.none(),
          noBrowser: Option.none(),
          autoBootstrapProjectFromCwd: Option.none(),
          logWebSocketEvents: Option.none(),
          lan: Option.none(),
        },
        Option.none(),
        {
          startupPresentation: "headless",
        },
      ).pipe(
        Effect.provide(
          Layer.mergeAll(
            ConfigProvider.layer(
              ConfigProvider.fromEnv({
                env: {
                  Z3CODE_NO_BROWSER: "false",
                  Z3CODE_AUTO_BOOTSTRAP_PROJECT_FROM_CWD: "true",
                },
              }),
            ),
            NetService.layer,
          ),
        ),
      );

      expect(resolved).toEqual({
        logLevel: "Info",
        ...defaultObservabilityConfig,
        port: 3737,
        cwd: process.cwd(),
        baseDir,
        ...derivedPaths,
        host: "127.0.0.1",
        staticDir: resolved.staticDir,
        devUrl: undefined,
        noBrowser: true,
        startupPresentation: "headless",
        autoBootstrapProjectFromCwd: false,
        logWebSocketEvents: false,
      });
    }),
  );

  const minimalWebFlags = (baseDir: string) => ({
    port: Option.some(3737),
    host: Option.none<string>(),
    baseDir: Option.some(baseDir),
    cwd: Option.none<string>(),
    devUrl: Option.none<URL>(),
    noBrowser: Option.none<boolean>(),
    autoBootstrapProjectFromCwd: Option.none<boolean>(),
    logWebSocketEvents: Option.none<boolean>(),
    lan: Option.none<boolean>(),
  });

  it.effect("binds, selects a port for and announces 127.0.0.1 when the host is localhost", () =>
    Effect.gen(function* () {
      const baseDir = yield* FileSystem.FileSystem.pipe(
        Effect.flatMap((fs) => fs.makeTempDirectoryScoped({ prefix: "t3-cli-localhost-host-" })),
      );
      const selected: Array<string | undefined> = [];
      const config = yield* resolveServerConfig(
        { ...minimalWebFlags(baseDir), port: Option.none(), host: Option.some("localhost") },
        Option.none(),
        {
          selectAutomaticPort: (_preferred, host) =>
            Effect.sync(() => {
              selected.push(host);
              return 50_123;
            }),
        },
      ).pipe(
        Effect.provide(
          Layer.merge(NetService.layer, ConfigProvider.layer(ConfigProvider.fromEnv({ env: {} }))),
        ),
      );

      expect(config.host).toBe("127.0.0.1");
      expect(selected).toEqual(["127.0.0.1"]);
      expect(resolveLocalOrigin(config.host, config.port)).toBe("http://127.0.0.1:50123");
    }),
  );

  it.effect("uses the automatic port selector only when no port is configured", () =>
    Effect.gen(function* () {
      const baseDir = yield* FileSystem.FileSystem.pipe(
        Effect.flatMap((fs) => fs.makeTempDirectoryScoped({ prefix: "t3-cli-auto-port-" })),
      );
      const selected: Array<readonly [number, string | undefined]> = [];
      const selectAutomaticPort = (preferred: number, host: string | undefined) =>
        Effect.sync(() => {
          selected.push([preferred, host]);
          return 50_123;
        });
      const resolvePort = (flags: {
        readonly port: Option.Option<number>;
        readonly host?: Option.Option<string>;
      }) =>
        resolveServerConfig({ ...minimalWebFlags(baseDir), ...flags }, Option.none(), {
          selectAutomaticPort,
        }).pipe(
          Effect.map((config) => config.port),
          Effect.provide(
            Layer.merge(
              NetService.layer,
              ConfigProvider.layer(ConfigProvider.fromEnv({ env: {} })),
            ),
          ),
        );

      expect(yield* resolvePort({ port: Option.none() })).toBe(50_123);
      expect(yield* resolvePort({ port: Option.none(), host: Option.some("192.0.2.7") })).toBe(
        50_123,
      );
      expect(selected).toEqual([
        [3737, "127.0.0.1"],
        [3737, "192.0.2.7"],
      ]);
      expect(yield* resolvePort({ port: Option.some(8788) })).toBe(8788);
      expect(selected).toHaveLength(2);
    }),
  );

  it.effect(
    "takes export endpoints only from saved settings and leaves the export variables to child processes",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const baseDir = yield* fs.makeTempDirectoryScoped({
          prefix: "t3-cli-config-otel-settings-",
        });
        const derivedPaths = yield* deriveExplicitServerPaths(baseDir, undefined);
        yield* fs.makeDirectory(path.dirname(derivedPaths.settingsPath), { recursive: true });
        yield* fs.writeFileString(
          derivedPaths.settingsPath,
          `${JSON.stringify({ observability: { otlpLogsUrl: "http://settings.test:4318/v1/logs" } })}\n`,
        );
        const ignored = {
          Z3CODE_OTLP_TRACES_URL: "http://t3.test:4318/v1/traces",
          Z3CODE_OTLP_METRICS_URL: "http://t3.test:4318/v1/metrics",
          Z3CODE_OTLP_LOGS_URL: "http://t3.test:4318/v1/logs",
          Z3CODE_OTLP_HEADERS: "x-key=secret",
          OTEL_EXPORTER_OTLP_ENDPOINT: "http://otel.test:4318",
          OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: "http://otel-traces.test:4318/custom",
          OTEL_EXPORTER_OTLP_METRICS_ENDPOINT: "http://otel-metrics.test:4318/custom",
          OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: "http://otel-logs.test:4318/custom",
          OTEL_EXPORTER_OTLP_HEADERS: "x-key=otel",
          OTEL_EXPORTER_OTLP_PROTOCOL: "http/json",
          OTEL_LOGS_EXPORTER: "none",
        };
        const env = {
          ...ignored,
          Z3CODE_OTLP_PROTOCOL: "http/protobuf",
          Z3CODE_OTLP_EXPORT_INTERVAL_MS: "5000",
          Z3CODE_OTEL_SDK_DISABLED: "false",
        };
        const restoreEnvironment = setProcessEnvironment(env);

        const { resolved, childEnvironment } = yield* resolveServerConfig(
          { ...minimalWebFlags(baseDir), port: Option.some(4888) },
          Option.none(),
        ).pipe(
          Effect.map((resolved) => ({
            resolved,
            childEnvironment: NodeChildProcess.execFileSync(
              process.execPath,
              [
                "--print",
                "JSON.stringify(Object.fromEntries(process.argv.slice(1).map((key) => [key, process.env[key]])))",
                ...Object.keys(ignored),
              ],
              { encoding: "utf8" },
            ),
          })),
          Effect.provide(
            Layer.mergeAll(ConfigProvider.layer(ConfigProvider.fromEnv()), NetService.layer),
          ),
          Effect.ensuring(Effect.sync(restoreEnvironment)),
        );

        expect(resolved.otlpTracesUrl).toBeUndefined();
        expect(resolved.otlpMetricsUrl).toBeUndefined();
        expect(resolved.otlpLogsUrl).toBe("http://settings.test:4318/v1/logs");
        expect(resolved.otlpLogsExport).toEqual({
          ...DEFAULT_SIGNAL_EXPORT,
          protocol: "http/protobuf",
          exportIntervalMs: 5_000,
        });
        expect(JSON.parse(childEnvironment)).toEqual(ignored);
      }),
  );

  it.effect("binds loopback unless a host or LAN mode is passed explicitly", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "t3-cli-bind-test-" });
      const env = { Z3CODE_HOST: "0.0.0.0", Z3CODE_LAN: "true" };
      const resolveHost = (
        flags: Partial<Pick<ReturnType<typeof minimalWebFlags>, "host" | "lan">>,
      ) =>
        resolveServerConfig({ ...minimalWebFlags(baseDir), ...flags }, Option.none()).pipe(
          Effect.map(({ host, privateNetworkOnly }) => ({ host, privateNetworkOnly })),
          Effect.provide(
            Layer.merge(NetService.layer, ConfigProvider.layer(ConfigProvider.fromEnv({ env }))),
          ),
        );

      expect(yield* resolveHost({})).toEqual({ host: "127.0.0.1", privateNetworkOnly: undefined });
      expect(yield* resolveHost({ lan: Option.some(true) })).toEqual({
        host: "0.0.0.0",
        privateNetworkOnly: true,
      });
      expect(yield* resolveHost({ host: Option.some("::"), lan: Option.some(true) })).toEqual({
        host: "::",
        privateNetworkOnly: undefined,
      });
    }),
  );

  it.effect("rejects an empty host as a usage error", () =>
    Effect.gen(function* () {
      const command = Command.make("server", sharedServerCommandFlags, () => Effect.void);
      const error = yield* Command.runWith(command, { version: "0.0.0" })(["--host", ""]).pipe(
        Effect.flip,
      );
      expect(error).toMatchObject({
        _tag: "ShowHelp",
        errors: [{ _tag: "InvalidValue", option: "host", value: "" }],
      });
    }),
  );
});

it.live("listens only on loopback when the server starts without arguments", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "t3-cli-loopback-test-" });
    const entry = yield* path.fromFileUrl(new URL("../bin.ts", import.meta.url));
    const preloader = `
      import { tracingChannel } from "node:diagnostics_channel";
      import { Server } from "node:http";
      tracingChannel("net.server.listen").asyncEnd.subscribe(({ server }) => {
        if (server instanceof Server) {
          const { address, port } = server.address();
          process.stdout.write("bound:" + address + ":" + port + "\\n");
        }
      });
    `;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const child = yield* spawner.spawn(
      ChildProcess.make(
        process.execPath,
        ["--import", `data:text/javascript,${encodeURIComponent(preloader)}`, entry],
        {
          env: {
            Z3CODE_HOME: baseDir,
            Z3CODE_NO_BROWSER: "true",
            Z3CODE_LOG_LEVEL: "Debug",
          },
          extendEnv: false,
          stderr: "inherit",
        },
      ),
    );
    const startup = yield* child.stdout.pipe(
      Stream.decodeText(),
      Stream.splitLines,
      Stream.takeUntil((line) => line.includes("startup phase: complete")),
      Stream.filter(
        (line) => line.startsWith("bound:") || line.includes("startup phase: complete"),
      ),
      Stream.runCollect,
    );
    expect(startup).toEqual([
      expect.stringMatching(/^bound:127\.0\.0\.1:\d+$/),
      expect.stringContaining("startup phase: complete"),
    ]);
    const response = yield* HttpClient.execute(
      HttpClientRequest.post(
        `http://${startup[0]!.slice("bound:".length)}/api/connect/relay-config`,
      ),
    );
    expect(response.status).toBe(404);
  }).pipe(Effect.provide([NodeServices.layer, FetchHttpClient.layer])),
);
