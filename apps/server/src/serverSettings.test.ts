import * as SecureRandom from "effect/crypto/SecureRandom";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import {
  DEFAULT_SERVER_SETTINGS,
  ModelSelection,
  ProjectId,
  ProjectScript,
  ProviderDriverKind,
  ProviderInstanceId,
  ServerSettings,
} from "@t3tools/contracts";
import { createModelSelection } from "@t3tools/shared/model";
import { assert, it } from "@effect/vitest";
import * as Clock from "effect/Clock";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as SqlClient from "effect/sql/SqlClient";
import * as TestClock from "effect/testing/TestClock";
import * as ServerConfig from "./config.ts";
import * as SqlitePersistence from "./persistence/Sqlite.ts";
import { writeFileStringAtomically } from "@t3tools/shared/atomicWrite";
import { redactConfiguredUrl } from "@t3tools/shared/httpObservability";
import * as ServerSettingsModule from "./serverSettings.ts";

const decodeServerSettings = Schema.decodeUnknownEffect(ServerSettings);
const decodeServerSettingsJson = Schema.decodeUnknownEffect(Schema.fromJsonString(ServerSettings));

const layerServerSettings = () =>
  ServerSettingsModule.layer.pipe(
    Layer.provideMerge(Layer.fresh(SqlitePersistence.layerMemory)),
    Layer.provideMerge(
      Layer.fresh(
        ServerConfig.layerTest(process.cwd(), {
          prefix: "z3code-server-settings-test-",
        }),
      ),
    ),
  );

it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))("server settings", (it) => {
  it.effect("persists and broadcasts model preferences to other connected clients", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const service = yield* ServerSettingsModule.ServerSettingsService;
        const config = yield* ServerConfig.ServerConfig;
        const fs = yield* FileSystem.FileSystem;
        const provider = ProviderInstanceId.make("codex_work");
        const patch = {
          favorites: [{ provider, model: "sol" }],
          providerModelPreferences: {
            [provider]: { hiddenModels: ["astra"], modelOrder: ["sol"] },
          },
        };
        const changes = yield* service.subscribeChanges;
        yield* service.updateSettings(patch);
        const received = Option.getOrThrow(yield* Stream.runHead(changes));
        assert.deepEqual(received.favorites, patch.favorites);
        assert.deepEqual(received.providerModelPreferences, patch.providerModelPreferences);
        const saved = yield* decodeServerSettingsJson(
          yield* fs.readFileString(config.settingsPath),
        );
        assert.deepEqual(saved.favorites, patch.favorites);
        assert.deepEqual(saved.providerModelPreferences, patch.providerModelPreferences);
        const hidden = yield* service.updateSettings({
          setModelsHidden: [{ provider, model: "sol", hidden: true }],
        });
        assert.deepEqual(hidden.providerModelPreferences?.[provider], {
          hiddenModels: ["astra", "sol"],
          modelOrder: ["sol"],
        });
        const shown = yield* service.updateSettings({
          setModelsHidden: [{ provider, model: "astra", hidden: false }],
        });
        assert.deepEqual(shown.providerModelPreferences?.[provider], {
          hiddenModels: ["sol"],
          modelOrder: ["sol"],
        });
        assert.deepEqual(
          (yield* decodeServerSettingsJson(yield* fs.readFileString(config.settingsPath)))
            .providerModelPreferences,
          shown.providerModelPreferences,
        );
        yield* service.updateSettings({ favorites: [], providerModelPreferences: {} });

        const migrated = yield* service.updateSettings({ migrateModelPreferences: patch });
        assert.deepEqual(migrated.favorites, []);
        assert.deepEqual(migrated.providerModelPreferences, {});
      }),
    ).pipe(Effect.provide(layerServerSettings())),
  );
  it.effect("migrates saved token delivery to paragraph buffering without resetting settings", () =>
    Effect.gen(function* () {
      const config = yield* ServerConfig.ServerConfig;
      const fs = yield* FileSystem.FileSystem;
      const service = yield* ServerSettingsModule.ServerSettingsService;
      yield* fs.writeFileString(
        config.settingsPath,
        `{
          "responseStreamingMode": "token",
          "continueThreadsAfterServerUpdate": false,
          "projectSettingsOverrides": {
            "legacy": { "responseStreamingMode": "token", "continueThreadsAfterServerUpdate": false },
            "buffered": { "responseStreamingMode": "turn" },
            "inherited": { "continueThreadsAfterServerUpdate": true }
          }
        }`,
      );

      const settings = yield* service.getSettings;
      assert.equal(settings.responseStreamingMode, "paragraph");
      assert.isFalse(settings.continueThreadsAfterServerUpdate);
      assert.deepEqual(settings.projectSettingsOverrides, {
        [ProjectId.make("legacy")]: {
          responseStreamingMode: "paragraph",
          continueThreadsAfterServerUpdate: false,
        },
        [ProjectId.make("buffered")]: { responseStreamingMode: "turn" },
        [ProjectId.make("inherited")]: { continueThreadsAfterServerUpdate: true },
      });

      yield* service.updateSettings({ responseStreamingMode: "turn" });
      const persisted = yield* decodeServerSettingsJson(
        yield* fs.readFileString(config.settingsPath),
      );
      assert.equal(persisted.responseStreamingMode, "turn");
      assert.deepEqual(persisted.projectSettingsOverrides, settings.projectSettingsOverrides);
    }).pipe(Effect.provide(layerServerSettings())),
  );

  it.effect("saves through a symlinked settings file without replacing the link", () =>
    Effect.gen(function* () {
      const config = yield* ServerConfig.ServerConfig;
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const service = yield* ServerSettingsModule.ServerSettingsService;
      const dotfiles = yield* fs.makeTempDirectoryScoped({ prefix: "t3-settings-dotfiles-" });
      const linkedSettingsPath = path.join(dotfiles, "settings.json");
      yield* fs.writeFileString(linkedSettingsPath, `{ "responseStreamingMode": "turn" }`);
      yield* fs.remove(config.settingsPath, { force: true });
      yield* fs.symlink(linkedSettingsPath, config.settingsPath);

      yield* service.updateSettings({ responseStreamingMode: "paragraph" });

      assert.equal(yield* fs.readLink(config.settingsPath), linkedSettingsPath);
      const persisted = yield* decodeServerSettingsJson(
        yield* fs.readFileString(linkedSettingsPath),
      );
      assert.equal(persisted.responseStreamingMode, "paragraph");
    }).pipe(Effect.provide(layerServerSettings())),
  );

  it.effect("deep merges nested settings updates without dropping siblings", () =>
    Effect.gen(function* () {
      const serverSettings = yield* ServerSettingsModule.ServerSettingsService;

      yield* serverSettings.updateSettings({
        observability: { otlpTracesUrl: "http://localhost:4318/v1/traces" },
        textGenerationModelSelection: {
          instanceId: ProviderInstanceId.make("codex"),
          model: DEFAULT_SERVER_SETTINGS.textGenerationModelSelection.model,
          options: createModelSelection(
            ProviderInstanceId.make("codex"),
            DEFAULT_SERVER_SETTINGS.textGenerationModelSelection.model,
            [
              { id: "reasoningEffort", value: "high" },
              { id: "fastMode", value: true },
            ],
          ).options!,
        },
      });

      const next = yield* serverSettings.updateSettings({
        observability: { otlpMetricsUrl: "http://localhost:4318/v1/metrics" },
        textGenerationModelSelection: {
          options: [{ id: "fastMode", value: false }],
        },
      });

      assert.equal(next.observability.otlpTracesUrl, "http://localhost:4318/v1/traces");
      assert.equal(next.observability.otlpMetricsUrl, "http://localhost:4318/v1/metrics");
      assert.deepEqual(
        next.textGenerationModelSelection,
        createModelSelection(
          ProviderInstanceId.make("codex"),
          DEFAULT_SERVER_SETTINGS.textGenerationModelSelection.model,
          [
            { id: "reasoningEffort", value: "high" },
            { id: "fastMode", value: false },
          ],
        ),
      );
    }).pipe(Effect.provide(layerServerSettings())),
  );

  it.effect(
    "never writes embedded OTLP credentials and preserves environment references on save",
    () =>
      Effect.gen(function* () {
        const serverSettings = yield* ServerSettingsModule.ServerSettingsService;
        const tracesUrl = "https://otel.example/v1/traces?api_key=$OTLP_KEY";
        const raw = "https://user:otlp-password@example.com/v1/traces?api_key=otlp-key";
        const rejected = yield* serverSettings.updateSettings({
          observability: { otlpTracesUrl: raw },
        });
        assert.equal(rejected.observability.otlpTracesUrl, "");
        const fs = yield* FileSystem.FileSystem;
        const disk = yield* fs.readFileString((yield* ServerConfig.ServerConfig).settingsPath);
        assert.notInclude(disk, "otlp-password");
        assert.notInclude(disk, "otlp-key");
        const legacy = ServerSettingsModule.redactServerSettingsForClient({
          ...rejected,
          observability: { ...rejected.observability, otlpTracesUrl: raw },
        });
        assert.equal(legacy.observability.otlpTracesUrl, redactConfiguredUrl(raw));
        assert.notInclude(JSON.stringify(legacy), "otlp-password");
        assert.notInclude(JSON.stringify(legacy), "otlp-key");
        const metricsUrl = "http://localhost:4318/v1/metrics";
        const saved = yield* serverSettings.updateSettings({
          observability: { otlpTracesUrl: tracesUrl, otlpMetricsUrl: metricsUrl },
        });

        const client = ServerSettingsModule.redactServerSettingsForClient(saved);
        assert.notInclude(JSON.stringify(client), "otlp-password");
        assert.notInclude(JSON.stringify(client), "otlp-key");
        assert.equal(client.observability.otlpMetricsUrl, metricsUrl);
        // The same form the server config reports for a running endpoint, so Settings can compare them.
        assert.equal(client.observability.otlpTracesUrl, tracesUrl);

        const echoed = yield* serverSettings.updateSettings({
          observability: client.observability,
        });
        assert.equal(echoed.observability.otlpTracesUrl, tracesUrl);
        assert.equal(echoed.observability.otlpMetricsUrl, metricsUrl);

        const edited = yield* serverSettings.updateSettings({
          observability: { otlpTracesUrl: "https://otel.example/v1/traces" },
        });
        assert.equal(edited.observability.otlpTracesUrl, "https://otel.example/v1/traces");
      }).pipe(Effect.provide(layerServerSettings())),
  );

  it.effect("keeps an external settings edit that the watcher has not reloaded yet", () =>
    Effect.gen(function* () {
      const config = yield* ServerConfig.ServerConfig;
      const fs = yield* FileSystem.FileSystem;
      const serverSettings = yield* ServerSettingsModule.ServerSettingsService;
      yield* serverSettings.getSettings;

      yield* writeFileStringAtomically({
        filePath: config.settingsPath,
        contents: `{ "responseStreamingMode": "turn" }`,
      });
      yield* serverSettings.updateSettings({
        observability: { otlpTracesUrl: "http://localhost:4318/v1/traces" },
      });

      const saved = yield* decodeServerSettingsJson(yield* fs.readFileString(config.settingsPath));
      assert.equal(saved.responseStreamingMode, "turn");
      assert.equal(saved.observability.otlpTracesUrl, "http://localhost:4318/v1/traces");

      yield* writeFileStringAtomically({
        filePath: config.settingsPath,
        contents: `{ "responseStreamingMode": "paragraph" }`,
      });
      const instanceId = ProviderInstanceId.make("acpRegistry_kilo");
      yield* serverSettings.updateProviderInstance({
        operation: "upsert",
        instanceId,
        instance: {
          driver: ProviderDriverKind.make("acpRegistry"),
          displayName: "Kilo",
          config: { agentId: "kilo", distribution: "auto" },
        },
      });

      const afterProviderSave = yield* decodeServerSettingsJson(
        yield* fs.readFileString(config.settingsPath),
      );
      assert.equal(afterProviderSave.responseStreamingMode, "paragraph");
      assert.equal(afterProviderSave.providerInstances[instanceId]?.displayName, "Kilo");
    }).pipe(Effect.provide(layerServerSettings())),
  );

  it.effect("refuses to save over a settings file it cannot parse", () =>
    Effect.gen(function* () {
      const config = yield* ServerConfig.ServerConfig;
      const fs = yield* FileSystem.FileSystem;
      const serverSettings = yield* ServerSettingsModule.ServerSettingsService;
      yield* serverSettings.getSettings;
      const raw = `{ "responseStreamingMode": "turn", `;
      yield* fs.writeFileString(config.settingsPath, raw);

      const error = yield* Effect.flip(
        serverSettings.updateSettings({
          observability: { otlpTracesUrl: "http://localhost:4318/v1/traces" },
        }),
      );

      assert.equal(error.operation, "read-file");
      assert.equal(error.settingsPath, config.settingsPath);
      assert.instanceOf(error.cause, Error);
      assert.equal(yield* fs.readFileString(config.settingsPath), raw);
    }).pipe(Effect.provide(layerServerSettings())),
  );

  it.effect.each(["codex"])(
    "falls back to enabled instance %s after disabling the selection",
    (fallbackId) =>
      Effect.scoped(
        Effect.gen(function* () {
          const serverSettings = yield* ServerSettingsModule.ServerSettingsService;
          const serverConfig = yield* ServerConfig.ServerConfig;
          const fileSystem = yield* FileSystem.FileSystem;
          const writerId = ProviderInstanceId.make("writer");
          const fallbackInstanceId = ProviderInstanceId.make(fallbackId);
          const selection = { instanceId: writerId, model: "claude-sonnet-4-6" };
          const providerInstances = {
            [ProviderInstanceId.make("claudeAgent")]: {
              driver: ProviderDriverKind.make("claudeAgent"),
              enabled: false,
            },
            [fallbackInstanceId]: {
              driver: ProviderDriverKind.make("codex"),
              enabled: true,
              config: {},
            },
            [writerId]: {
              driver: ProviderDriverKind.make("claudeAgent"),
              enabled: true,
              config: {},
            },
          };

          yield* serverSettings.updateSettings({
            providerInstances,
            textGenerationModelSelection: selection,
          });
          const changes = yield* serverSettings.subscribeChanges;

          const next = yield* serverSettings.updateSettings({
            providerInstances: {
              ...providerInstances,
              [writerId]: { ...providerInstances[writerId]!, enabled: false },
            },
          });
          const fallbackSelection = {
            instanceId: fallbackInstanceId,
            model: DEFAULT_SERVER_SETTINGS.textGenerationModelSelection.model,
          };
          assert.deepEqual(next.textGenerationModelSelection, fallbackSelection);
          assert.deepEqual(
            (yield* serverSettings.getSettings).textGenerationModelSelection,
            fallbackSelection,
          );
          const change = Option.getOrUndefined(yield* Stream.runHead(changes));
          assert.deepEqual(change?.textGenerationModelSelection, fallbackSelection);

          const persisted = yield* fileSystem
            .readFileString(serverConfig.settingsPath)
            .pipe(
              Effect.flatMap(Schema.decodeUnknownEffect(Schema.fromJsonString(ServerSettings))),
            );
          assert.deepEqual(persisted.textGenerationModelSelection, selection);

          const restored = yield* serverSettings.updateSettings({ providerInstances });
          assert.deepEqual(restored.textGenerationModelSelection, selection);
        }),
      ).pipe(Effect.provide(layerServerSettings())),
  );

  it.effect("skips explicitly disabled default instances when choosing a fallback", () =>
    Effect.gen(function* () {
      const serverSettings = yield* ServerSettingsModule.ServerSettingsService;
      const next = yield* serverSettings.updateSettings({
        providerInstances: {
          [ProviderInstanceId.make("codex")]: {
            driver: ProviderDriverKind.make("codex"),
            enabled: false,
            config: {},
          },
        },
      });

      assert.equal(next.textGenerationModelSelection.instanceId, "claudeAgent");
      assert.equal(next.textGenerationModelSelection.model, "claude-haiku-5-5");
    }).pipe(Effect.provide(layerServerSettings())),
  );

  it.effect("moves customized legacy provider settings into default instances on load", () =>
    Effect.gen(function* () {
      const serverConfig = yield* ServerConfig.ServerConfig;
      const fileSystem = yield* FileSystem.FileSystem;
      const serverSettings = yield* ServerSettingsModule.ServerSettingsService;
      yield* fileSystem.writeFileString(
        serverConfig.settingsPath,
        JSON.stringify({
          addProjectBaseDirectory: "~/Development",
          providers: {
            codex: { binaryPath: "/opt/guard/bin/codex" },
            claudeAgent: { enabled: false },
            cursor: { enabled: false },
            grok: { enabled: false },
            opencode: { enabled: false },
          },
        }),
      );

      const settings = yield* serverSettings.getSettings;

      assert.deepEqual(settings.providerInstances, {
        [ProviderInstanceId.make("codex")]: {
          driver: ProviderDriverKind.make("codex"),
          config: { binaryPath: "/opt/guard/bin/codex" },
        },
        [ProviderInstanceId.make("claudeAgent")]: {
          driver: ProviderDriverKind.make("claudeAgent"),
          enabled: false,
          config: {},
        },
      });

      const persisted = JSON.parse(yield* fileSystem.readFileString(serverConfig.settingsPath));
      assert.isUndefined(persisted.providers);
      assert.equal(persisted.addProjectBaseDirectory, "~/Development");
      assert.deepEqual(persisted.providerInstances.codex, {
        driver: "codex",
        config: { binaryPath: "/opt/guard/bin/codex" },
      });
    }).pipe(Effect.provide(layerServerSettings())),
  );

  it.effect("ignores removed usage limit sources while loading saved settings", () =>
    Effect.gen(function* () {
      const config = yield* ServerConfig.ServerConfig;
      const fs = yield* FileSystem.FileSystem;
      const saved = {
        kind: "cliproxy",
        url: "https://hub.example.test",
        managementKey: "legacy-fixture",
        enabled: true,
      } as const;
      yield* fs.writeFileString(
        config.settingsPath,
        JSON.stringify({ usageLimitSources: { hub: saved } }),
      );
      const service = yield* ServerSettingsModule.ServerSettingsService;
      const settings = yield* service.getSettings;
      assert.notProperty(settings, "usageLimitSources");
    }).pipe(Effect.provide(layerServerSettings())),
  );

  it.effect(
    "loads OpenCode settings saved with an external server without exposing the password",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const config = yield* ServerConfig.ServerConfig;
        const instanceId = ProviderInstanceId.make("opencode");
        const retiredCredential = Buffer.from(
          yield* (yield* SecureRandom.SecureRandom).randomBytes(16),
        ).toString("hex");
        yield* fs.writeFileString(
          config.settingsPath,
          JSON.stringify({
            providerInstances: {
              [instanceId]: {
                driver: "opencode",
                config: {
                  binaryPath: "opencode-custom",
                  serverUrl: "https://example.com/opencode",
                  serverPassword: retiredCredential,
                },
              },
            },
          }),
        );
        const service = yield* ServerSettingsModule.ServerSettingsService;
        const saved = yield* service.getSettings;
        assert.deepEqual(saved.providerInstances[instanceId]?.config, {
          binaryPath: "opencode-custom",
        });
        const client = ServerSettingsModule.redactServerSettingsForClient(saved);
        assert.notInclude(JSON.stringify(client), retiredCredential);
      }).pipe(Effect.provide(layerServerSettings())),
  );

  it.effect("loads settings containing a legacy Anthropic text generator", () =>
    Effect.gen(function* () {
      const config = yield* ServerConfig.ServerConfig;
      const fs = yield* FileSystem.FileSystem;
      const current = ProviderInstanceId.make("custom");
      const baseUrl = "https://example.com/compatible/v1";
      yield* fs.writeFileString(
        config.settingsPath,
        JSON.stringify({
          textGenerators: {
            legacy: { kind: "anthropic", baseUrl: "https://example.com/legacy/v1" },
            [current]: { kind: "openaiCompatible", baseUrl },
          },
        }),
      );
      const service = yield* ServerSettingsModule.ServerSettingsService;
      const settings = yield* service.getSettings;
      assert.strictEqual(settings.textGenerators[current]?.baseUrl, baseUrl);
      assert.notProperty(settings.textGenerators, "legacy");
    }).pipe(Effect.provide(layerServerSettings())),
  );

  it.effect("loads a branch prefix from settings saved with semantic branch naming", () =>
    Effect.gen(function* () {
      const config = yield* ServerConfig.ServerConfig;
      const fs = yield* FileSystem.FileSystem;
      yield* fs.writeFileString(
        config.settingsPath,
        JSON.stringify({ branchNamingMode: "semantic", branchNamePrefix: "work" }),
      );
      const service = yield* ServerSettingsModule.ServerSettingsService;
      assert.strictEqual((yield* service.getSettings).branchNamePrefix, "work");
    }).pipe(Effect.provide(layerServerSettings())),
  );

  it.effect("discards old provider keys on load and on the next save", () =>
    Effect.gen(function* () {
      const service = yield* ServerSettingsModule.ServerSettingsService;
      const config = yield* ServerConfig.ServerConfig;
      const fs = yield* FileSystem.FileSystem;
      yield* fs.writeFileString(
        config.settingsPath,
        JSON.stringify({
          providerInstances: {
            antigravity: {
              driver: "antigravity",
              config: { apiKey: "legacy-api-key", binaryPath: "custom-agy" },
              environment: [
                { name: "PROFILE", value: "work", sensitive: false },
                { name: "PRIVATE", value: "legacy-api-key", sensitive: true },
                { name: "GOOGLE_API_KEY", value: "legacy-api-key", sensitive: false },
              ],
            },
          },
          observability: { otlpLogsUrl: "https://example.test/logs?key=legacy-api-key" },
          textGenerators: {
            local: {
              kind: "openaiCompatible",
              baseUrl: "https://example.test/v1",
              apiKey: "legacy-api-key",
            },
          },
        }),
      );
      const saved = yield* service.getSettings;
      assert.notInclude(JSON.stringify(saved), "legacy-api-key");
      const agy = saved.providerInstances[ProviderInstanceId.make("antigravity")];
      assert.deepEqual(agy?.config, { binaryPath: "custom-agy" });
      assert.deepEqual(agy?.environment, [{ name: "PROFILE", value: "work" }]);
      assert.equal(saved.textGenerators[ProviderInstanceId.make("local")]?.apiKeyEnv, "");
      yield* service.updateSettings({});
      const client = ServerSettingsModule.redactServerSettingsForClient(saved);
      assert.notInclude(yield* fs.readFileString(config.settingsPath), "legacy-api-key");
      assert.notInclude(JSON.stringify(client), "legacy-api-key");
    }).pipe(Effect.provide(layerServerSettings())),
  );

  it.effect("drops a retained key reference when the endpoint changes", () =>
    Effect.gen(function* () {
      const service = yield* ServerSettingsModule.ServerSettingsService;
      const id = ProviderInstanceId.make("router");
      const save = (baseUrl: string, apiKeyEnv: string) =>
        service.updateSettings({
          textGenerators: { [id]: { kind: "openaiCompatible", baseUrl, apiKeyEnv, enabled: true } },
        });
      yield* save("https://router.test/v1", "ROUTER_KEY");
      const changed = yield* save("https://elsewhere.test/v1", "ROUTER_KEY");
      assert.strictEqual(changed.textGenerators[id]?.apiKeyEnv, "");
      const replaced = yield* save("https://router.test/v1", "OTHER_KEY");
      assert.strictEqual(replaced.textGenerators[id]?.apiKeyEnv, "OTHER_KEY");
      for (const [address, expected] of [
        ["https://router.test/v1/", "ROUTER_KEY"],
        ["https://Router.test/v1//", "ROUTER_KEY"],
        ["https://router.test:8443/v1", ""],
        ["http://router.test/v1", ""],
        ["https://router.test/V1", ""],
        ["https://router.test/v1/v1/", ""],
      ] as const) {
        yield* save("https://router.test/v1", "ROUTER_KEY");
        assert.strictEqual(
          (yield* save(address, "ROUTER_KEY")).textGenerators[id]?.apiKeyEnv,
          expected,
          address,
        );
      }
    }).pipe(Effect.provide(layerServerSettings())),
  );
  it.effect("folds legacy project overrides into projectSettingsOverrides once", () =>
    Effect.gen(function* () {
      const serverConfig = yield* ServerConfig.ServerConfig;
      const fileSystem = yield* FileSystem.FileSystem;
      const sql = yield* SqlClient.SqlClient;
      const serverSettings = yield* ServerSettingsModule.ServerSettingsService;
      const legacyProject = ProjectId.make("project-legacy");
      const scriptedProject = ProjectId.make("project-scripted");
      const script: ProjectScript = {
        id: "check",
        name: "Check",
        command: "npm test",
        icon: "play",
        runOnWorktreeCreate: false,
      };
      const model = createModelSelection(ProviderInstanceId.make("codex"), "gpt-5.5");
      const encodeModelSelection = Schema.encodeEffect(Schema.fromJsonString(ModelSelection));

      const modelJson = yield* encodeModelSelection(model);
      const encodeProjectScripts = Schema.encodeEffect(
        Schema.fromJsonString(Schema.Array(ProjectScript)),
      );

      const scriptsJson = yield* encodeProjectScripts([script]);
      for (const [projectId, modelColumn, envMode, autoPull, scripts] of [
        [legacyProject, modelJson, "worktree", 1, scriptsJson],
        [scriptedProject, null, null, 0, scriptsJson],
      ] as const) {
        yield* sql`
          INSERT INTO projection_projects (
            project_id, title, workspace_root, default_model_selection_json,
            default_thread_env_mode, auto_pull, scripts_json, created_at, updated_at
          )
          VALUES (
            ${projectId}, ${"Project"}, ${`/tmp/${projectId}`}, ${modelColumn},
            ${envMode}, ${autoPull}, ${scripts},
            ${"2026-08-25T00:00:00.000Z"}, ${"2026-08-25T00:00:00.000Z"}
          )
        `;
      }
      yield* fileSystem.writeFileString(
        serverConfig.settingsPath,
        `{"projectAgentBrowserAccessOverrides":{"${legacyProject}":false},"projectAutoPullOverrides":{"${scriptedProject}":true},"projectScriptOverrides":{"${legacyProject}":null}}`,
      );

      const settings = yield* serverSettings.getSettings;
      assert.isTrue(settings.projectSettingsFolded);
      assert.deepEqual<ServerSettings["projectSettingsOverrides"]>(
        settings.projectSettingsOverrides,
        {
          [legacyProject]: {
            defaultModelSelection: model,
            defaultThreadEnvMode: "worktree",
          },
          [scriptedProject]: { defaultProjectScripts: [script] },
        },
      );

      assert.deepEqual<ServerSettings["projectScriptOverrides"]>(settings.projectScriptOverrides, {
        [scriptedProject]: [script],
      });

      yield* serverSettings.updateSettings({
        projectSettingsOverrides: { [legacyProject]: null },
      });
      const raw = yield* fileSystem.readFileString(serverConfig.settingsPath);
      const persisted = yield* decodeServerSettings(JSON.parse(raw));
      assert.isTrue(persisted.projectSettingsFolded);
      assert.isUndefined(persisted.projectSettingsOverrides[legacyProject]);
    }).pipe(Effect.provide(layerServerSettings())),
  );

  it.effect.each([
    { label: "malformed JSON", broken: '{"continueThreadsAfterServerUpdate": tru' },
    { label: "invalid retention", broken: '{"usageHistoryRetentionDays": 0}' },
  ])("leaves settings.json with $label untouched and disables destructive defaults", ({ broken }) =>
    Effect.gen(function* () {
      const serverConfig = yield* ServerConfig.ServerConfig;
      const fileSystem = yield* FileSystem.FileSystem;
      const sql = yield* SqlClient.SqlClient;
      const serverSettings = yield* ServerSettingsModule.ServerSettingsService;
      yield* sql`
        INSERT INTO projection_projects (
          project_id, title, workspace_root, auto_pull, scripts_json, created_at, updated_at
        )
        VALUES (
          ${"project-broken"}, ${"Project"}, ${"/tmp/project-broken"}, ${1}, ${"[]"},
          ${"2026-08-25T00:00:00.000Z"}, ${"2026-08-25T00:00:00.000Z"}
        )
      `;
      yield* fileSystem.writeFileString(serverConfig.settingsPath, broken);

      const settings = yield* serverSettings.getSettings;
      assert.isFalse(settings.projectSettingsFolded);
      assert.isFalse(settings.continueThreadsAfterServerUpdate);
      assert.equal(settings.usageHistoryRetentionDays, "unlimited");
      assert.equal(settings.defaultRuntimeMode, "approval-required");
      assert.deepEqual(settings.projectSettingsOverrides, {});

      assert.equal(yield* fileSystem.readFileString(serverConfig.settingsPath), broken);
    }).pipe(Effect.provide(layerServerSettings())),
  );
});

it.effect("publishes edits made before the restored settings watch is registered", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const dotfiles = yield* fs.makeTempDirectoryScoped({ prefix: "t3-settings-dotfiles-" });
    const active = path.join(dotfiles, "active");
    const restored = path.join(dotfiles, "restored");
    const target = path.join(active, "settings.json");
    yield* fs.makeDirectory(active);
    yield* fs.makeDirectory(restored);
    yield* fs.writeFileString(target, `{ "responseStreamingMode": "turn" }`);
    yield* fs.writeFileString(
      path.join(restored, "settings.json"),
      `{ "responseStreamingMode": "turn" }`,
    );

    const replaced = yield* Deferred.make<void>();
    const registering = yield* Deferred.make<void>();
    const allowRegistration = yield* Deferred.make<void>();
    const settingsLayer = layerServerSettings().pipe(
      Layer.provide(
        Layer.succeed(
          FileSystem.FileSystem,
          FileSystem.FileSystem.of({
            ...fs,
            watch: (directory, options) =>
              Stream.unwrap(
                Effect.gen(function* () {
                  if (directory === dotfiles) {
                    options?.onReady?.();
                    return Stream.fromEffect(Deferred.await(replaced)).pipe(
                      Stream.as({ _tag: "Create", path: "active" } as const),
                      Stream.concat(Stream.never),
                    );
                  }
                  if (directory === active && (yield* Deferred.isDone(replaced))) {
                    yield* Deferred.succeed(registering, undefined);
                    yield* Deferred.await(allowRegistration);
                  }
                  options?.onReady?.();
                  return Stream.never;
                }),
              ),
          }),
        ),
      ),
    );

    yield* Effect.gen(function* () {
      const config = yield* ServerConfig.ServerConfig;
      const service = yield* ServerSettingsModule.ServerSettingsService;
      yield* fs.symlink(target, config.settingsPath);
      const clock = yield* Clock.Clock;
      const debouncing = yield* Deferred.make<void>();
      // Registration wakes the stream, but the debounce timer is armed on a separate fiber.
      yield* service.start.pipe(
        Effect.provideService(Clock.Clock, {
          ...clock,
          sleep: (duration) =>
            Deferred.succeed(debouncing, undefined).pipe(Effect.andThen(clock.sleep(duration))),
        }),
      );
      const changes = yield* service.subscribeChanges;

      yield* fs.rename(active, path.join(dotfiles, "previous"));
      yield* fs.rename(restored, active);
      yield* Deferred.succeed(replaced, undefined);
      yield* Deferred.await(registering);
      yield* TestClock.adjust("1 second");
      yield* service.withSettingsSnapshot(() => Effect.void);
      yield* fs.writeFileString(target, `{ "responseStreamingMode": "paragraph" }`);
      yield* Deferred.succeed(allowRegistration, undefined);
      yield* Deferred.await(debouncing);
      yield* TestClock.adjust("1 second");

      const published = yield* changes.pipe(Stream.runHead);
      assert.equal(Option.getOrThrow(published).responseStreamingMode, "paragraph");
    }).pipe(Effect.provide(settingsLayer));
  }).pipe(Effect.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))),
);
