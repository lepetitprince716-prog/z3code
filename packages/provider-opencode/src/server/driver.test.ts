// @effect-diagnostics nodeBuiltinImport:off
import * as NodePath from "node:path";

import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { ProviderInstanceId, ProviderSessionId, ThreadId } from "@t3tools/contracts";
import type { OpenCodeSettings } from "../settings.ts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";

import * as IdAllocator from "@t3tools/provider-core/server/IdAllocator";
import * as McpProviderSessions from "@t3tools/provider-core/server/McpProviderSessions";
import * as ProviderEventLoggers from "@t3tools/provider-core/server/ProviderEventLoggers";
import * as OpenCodeRuntime from "./OpenCodeRuntime.ts";
import { OpenCodeDriver } from "./driver.ts";
import * as TestProviderHost from "@t3tools/provider-testing/TestProviderHost";

const serverStarts: Array<string> = [];
const reachedServer = (operation: string) =>
  Effect.sync(() => serverStarts.push(operation)).pipe(
    Effect.andThen(
      Effect.fail(
        new OpenCodeRuntime.OpenCodeRuntimeError({
          operation,
          detail: "reached a 1.x server path",
        }),
      ),
    ),
  );
const openCode2Runtime = {
  runOpenCodeCommand: () => Effect.succeed({ stdout: "opencode v2.0.18\n", stderr: "", code: 0 }),
  startOpenCodeServerProcess: ({ verify }: { readonly verify?: unknown }) =>
    reachedServer(verify === undefined ? "start-v1" : "start-v2"),
} as unknown as OpenCodeRuntime.OpenCodeRuntime["Service"];

const layer = Layer.mergeAll(
  IdAllocator.layer,
  McpProviderSessions.layer,
  TestProviderHost.layer(),
  Layer.succeed(
    ProviderEventLoggers.ProviderEventLoggers,
    ProviderEventLoggers.NoOpProviderEventLoggers,
  ),
  Layer.succeed(OpenCodeRuntime.OpenCodeRuntime, openCode2Runtime),
).pipe(Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)));

const create = (config: Partial<OpenCodeSettings>, http: HttpClient.HttpClient, enabled = true) =>
  OpenCodeDriver.create({
    instanceId: ProviderInstanceId.make("opencode-test"),
    displayName: undefined,
    environment: [],
    enabled,
    config: { ...OpenCodeDriver.defaultConfig(), ...config },
  }).pipe(Effect.provideService(HttpClient.HttpClient, http));

const noHttp = HttpClient.make(() => Effect.die("A local binary must not be probed over HTTP"));

it.layer(layer)("OpenCodeDriver runtime selection", (it) => {
  it.effect.each(["1.18.32", "opencode v2.2.5"])(
    "runs only --version before opening an OpenCode session: %s",
    (stdout) =>
      Effect.gen(function* () {
        const commands: Array<ReadonlyArray<string>> = [];
        const instance = yield* create({}, noHttp).pipe(
          Effect.provideService(OpenCodeRuntime.OpenCodeRuntime, {
            ...openCode2Runtime,
            runOpenCodeCommand: ({ args }) =>
              Effect.sync(() => {
                commands.push(args);
                return { stdout, stderr: "", code: 0 };
              }),
            startOpenCodeServerProcess: () => Effect.die("unexpected server start"),
          }),
        );
        yield* instance.snapshot.refresh;
        assert.isNotEmpty(commands);
        assert.isTrue(commands.every((args) => args.length === 1 && args[0] === "--version"));
        const snapshot = yield* instance.snapshot.getSnapshot;
        assert.deepEqual(
          snapshot.models.map((model) => model.slug),
          ["default"],
        );
      }),
  );

  it.effect("records the OpenCode 1 workspace catalog after a session starts", () =>
    Effect.gen(function* () {
      const threadId = ThreadId.make("opencode-inventory");
      const instance = yield* create({}, noHttp).pipe(
        Effect.provideService(OpenCodeRuntime.OpenCodeRuntime, {
          ...openCode2Runtime,
          runOpenCodeCommand: () => Effect.succeed({ stdout: "1.18.32", stderr: "", code: 0 }),
          startOpenCodeServerProcess: () =>
            Effect.succeed({
              url: "http://127.0.0.1:4096",
              version: "1.18.32",
              isRunning: Effect.succeed(true),
              exitCode: Effect.never,
            }),
          createOpenCodeSdkClient: () =>
            ({
              event: { subscribe: async () => ({ stream: Stream.toAsyncIterable(Stream.never) }) },
            }) as ReturnType<OpenCodeRuntime.OpenCodeRuntime["Service"]["createOpenCodeSdkClient"]>,
          loadOpenCodeInventory: () =>
            Effect.succeed({
              providerList: {
                connected: ["example"],
                all: [
                  {
                    id: "example",
                    name: "Example",
                    models: {
                      local: { id: "local", name: "Local", variants: {} },
                    },
                  },
                ],
                default: {},
              },
              agents: [],
              commands: [{ name: "review", description: "Review changes", hints: [] }],
              skills: [
                {
                  name: "lint",
                  description: "Lint the project",
                  location: "/project/.agents/skills/lint/SKILL.md",
                  content: "",
                },
              ],
            } as unknown as OpenCodeRuntime.OpenCodeInventory),
        }),
      );
      yield* instance.snapshot.refresh;
      yield* instance.orchestrationAdapter.openSession({
        threadId,
        providerSessionId: ProviderSessionId.make("opencode-inventory"),
        modelSelection: { instanceId: instance.instanceId, model: "default" },
        runtimePolicy: { cwd: "/project", runtimeMode: "full-access", interactionMode: "default" },
      });
      const learned = yield* instance.snapshot.streamChanges.pipe(
        Stream.dropWhile((snapshot) => snapshot.models.length < 2),
        Stream.runHead,
      );
      assert.equal(learned._tag, "Some");
      yield* instance.snapshot.refresh;
      const snapshot = yield* instance.snapshot.getSnapshot;
      assert.deepEqual(
        snapshot.models.map((model) => model.slug),
        ["default", "example/local"],
      );
      assert.deepEqual(
        snapshot.slashCommands.map((command) => command.name),
        ["compact", "review"],
      );
      assert.deepEqual(
        snapshot.skills.map((skill) => skill.name),
        ["lint"],
      );
      const scoped = snapshot.workspaceSnapshots?.find((entry) => entry.cwd === "/project");
      assert.deepEqual(scoped?.models, snapshot.models);
      assert.deepEqual(scoped?.slashCommands, snapshot.slashCommands);
      assert.deepEqual(scoped?.skills, snapshot.skills);
      assert.notProperty(snapshot, "modelsIncomplete");
    }),
  );

  it.effect("records the OpenCode 2 workspace catalog after a session starts", () =>
    Effect.gen(function* () {
      const cwd = "/project";
      const location = { directory: cwd };
      const url = "http://127.0.0.1:4096";
      const model = {
        id: "local",
        modelID: "local",
        providerID: "example",
        family: "example",
        name: "Local",
        compatibility: { reasoningField: "reasoning_content" },
        package: "@opencode/ai/providers/openai-compatible",
        settings: { apiKey: "example", baseURL: "https://example.com/api", provider: "example" },
        capabilities: { tools: true, input: ["text"], output: ["text"] },
        variants: [],
        time: { released: 1760659200000 },
        cost: [{ input: 0, output: 0, cache: { read: 0, write: 0 } }],
        status: "active",
        enabled: true,
        limit: { context: 200000, input: 160000, output: 32000 },
      };
      const jsonReplies: Record<string, unknown> = {
        "/api/info": { version: "2.2.5", pid: 1, urls: [], paths: { tmp: "/tmp" } },
        "/api/model": { location, data: [model] },
        "/api/command": { location, data: [{ name: "review" }] },
        "/api/skill": {
          location,
          data: [
            {
              id: "lint",
              name: "lint",
              path: "/project/.agents/skills/lint/SKILL.md",
              content: "",
            },
          ],
        },
        "/api/provider": { location, data: [] },
      };
      const http = HttpClient.make((request, address) =>
        Effect.sync(() =>
          HttpClientResponse.fromWeb(
            request,
            address.pathname === "/api/event"
              ? new Response(new ReadableStream(), {
                  headers: { "content-type": "text/event-stream" },
                })
              : Response.json(jsonReplies[address.pathname]),
          ),
        ),
      );
      const instance = yield* create({}, http).pipe(
        Effect.provideService(OpenCodeRuntime.OpenCodeRuntime, {
          ...openCode2Runtime,
          runOpenCodeCommand: () =>
            Effect.succeed({ stdout: "opencode v2.2.5", stderr: "", code: 0 }),
          startOpenCodeServerProcess: ({ verify }) =>
            Effect.gen(function* () {
              const version = yield* verify!(url);
              return { url, version, isRunning: Effect.succeed(true), exitCode: Effect.never };
            }),
        }),
      );
      const initial = yield* instance.snapshot.refresh;
      assert.isTrue(initial.modelsIncomplete);
      yield* instance.orchestrationAdapter.openSession({
        threadId: ThreadId.make("opencode2-inventory"),
        providerSessionId: ProviderSessionId.make("opencode2-inventory"),
        modelSelection: { instanceId: instance.instanceId, model: "default" },
        runtimePolicy: { cwd, runtimeMode: "full-access", interactionMode: "default" },
      });
      const snapshot = yield* instance.snapshot.getSnapshot;
      assert.deepEqual(
        snapshot.models.map((entry) => entry.slug),
        ["default", "example/local"],
      );
      assert.deepEqual(
        snapshot.slashCommands.map((command) => command.name),
        ["compact", "review"],
      );
      assert.deepEqual(
        snapshot.skills.map((skill) => skill.name),
        ["lint"],
      );
      const scoped = snapshot.workspaceSnapshots?.find((entry) => entry.cwd === cwd);
      assert.deepEqual(scoped?.models, snapshot.models);
      assert.deepEqual(scoped?.slashCommands, snapshot.slashCommands);
      assert.deepEqual(scoped?.skills, snapshot.skills);
      assert.notProperty(snapshot, "modelsIncomplete");
    }),
  );

  it.effect("never starts a 1.x server for an OpenCode 2 instance", () =>
    Effect.gen(function* () {
      serverStarts.length = 0;
      const instance = yield* create({}, noHttp);
      yield* Effect.flip(
        instance.textGeneration.generateThreadTitle({
          cwd: process.cwd(),
          message: "hello",
          modelSelection: { instanceId: instance.instanceId, model: "opencode/big-pickle" },
        }),
      );
      assert.deepStrictEqual(serverStarts, ["start-v2"]);
    }),
  );

  it.effect.each(["1.18.32", "opencode v2.2.4", "opencode v2.2.5"])(
    "advertises native goal support only for supported OpenCode versions: %s",
    (version) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "opencode-goal-capability-" });
        const binaryPath = NodePath.join(
          root,
          "lib",
          "node_modules",
          "@opencode",
          "cli",
          "bin",
          "opencode",
        );
        yield* fs.makeDirectory(NodePath.dirname(binaryPath), { recursive: true });
        yield* fs.writeFileString(binaryPath, "");
        const instance = yield* create({ binaryPath }, noHttp).pipe(
          Effect.provideService(OpenCodeRuntime.OpenCodeRuntime, {
            ...openCode2Runtime,
            runOpenCodeCommand: () => Effect.succeed({ stdout: version, stderr: "", code: 0 }),
          }),
        );
        yield* instance.snapshot.refresh;
        const capabilities = yield* instance.orchestrationAdapter.getCapabilities();
        assert.equal(
          capabilities.turns.supportsNativeGoals === true,
          version.endsWith("2.2.5") || version.endsWith("2.2.6"),
        );
      }),
  );
});

// npm links into opencode-ai for 1.x and @opencode/cli for 2.x.
const versionOutput: { current: string | undefined } = { current: undefined };
const versionProbes: Array<string> = [];
const changingRuntime = {
  runOpenCodeCommand: ({ binaryPath }: { readonly binaryPath: string }) =>
    Effect.sync(() => versionProbes.push(binaryPath)).pipe(
      Effect.andThen(
        versionOutput.current === undefined
          ? Effect.fail(
              new OpenCodeRuntime.OpenCodeRuntimeError({
                operation: "version",
                detail: "no version",
              }),
            )
          : Effect.succeed({ stdout: versionOutput.current, stderr: "", code: 0 }),
      ),
    ),
  startOpenCodeServerProcess: ({ verify }: { readonly verify?: unknown }) =>
    reachedServer(verify === undefined ? "start-v1" : "start-v2"),
} as unknown as OpenCodeRuntime.OpenCodeRuntime["Service"];
const layerUpdate = Layer.mergeAll(
  IdAllocator.layer,
  McpProviderSessions.layer,
  TestProviderHost.layer(),
  Layer.succeed(
    ProviderEventLoggers.ProviderEventLoggers,
    ProviderEventLoggers.NoOpProviderEventLoggers,
  ),
  Layer.succeed(OpenCodeRuntime.OpenCodeRuntime, changingRuntime),
).pipe(Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)));

it.layer(layerUpdate)("OpenCodeDriver updates", (it) => {
  it.effect(
    "opens sessions through OpenCode 2 after the binary is upgraded in place from 1.x",
    () =>
      Effect.gen(function* () {
        versionOutput.current = "1.18.18\n";
        const instance = yield* create({}, noHttp);
        // Let the startup status check claim the refresh permit, then wait behind it so it
        // cannot probe after the upgrade below.
        yield* Effect.yieldNow;
        yield* instance.snapshot.refresh;
        serverStarts.length = 0;
        const openSession = instance.orchestrationAdapter
          .openSession({
            threadId: ThreadId.make("thread-upgraded"),
            providerSessionId: ProviderSessionId.make("session-upgraded"),
            modelSelection: { instanceId: instance.instanceId, model: "opencode/big-pickle" },
            runtimePolicy: { runtimeMode: "full-access", interactionMode: "default", cwd: null },
          })
          .pipe(Effect.scoped, Effect.flip);

        yield* openSession;
        assert.deepStrictEqual(serverStarts, ["start-v1"], "1.x opens through the 1.x adapter");

        versionOutput.current = "opencode v2.2.4\n";
        serverStarts.length = 0;
        yield* openSession;
        assert.notInclude(
          serverStarts,
          "start-v1",
          "after upgrading to 2.x, the next session must not open through the 1.x adapter",
        );
        assert.include(serverStarts, "start-v2", "the OpenCode 2 adapter starts its server");
      }),
  );
});
