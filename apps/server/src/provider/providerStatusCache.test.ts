import * as NodeServices from "@effect/platform-node/NodeServices";
import {
  defaultInstanceIdForDriver,
  ProviderDriverKind,
  type ServerProvider,
} from "@t3tools/contracts";
import { createModelCapabilities } from "@t3tools/shared/model";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import { mergeProviderSnapshot } from "./ProviderRegistry.ts";

import {
  hydrateCachedProvider,
  readProviderStatusCache,
  writeProviderStatusCache,
} from "./providerStatusCache.ts";

const emptyCapabilities = createModelCapabilities({ optionDescriptors: [] });
const CODEX_DRIVER = ProviderDriverKind.make("codex");

const makeProvider = (
  provider: ProviderDriverKind,
  overrides?: Partial<ServerProvider>,
): ServerProvider => ({
  instanceId: defaultInstanceIdForDriver(provider),
  driver: provider,
  enabled: true,
  installed: true,
  version: "1.0.0",
  status: "ready",
  auth: { status: "authenticated" },
  checkedAt: "2026-04-11T00:00:00.000Z",
  models: [],
  slashCommands: [],
  skills: [],
  ...overrides,
});

it.layer(NodeServices.layer)("providerStatusCache", (it) => {
  it.effect("restores workspace catalogs and retains cached models until the first session", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const dir = yield* fs.makeTempDirectoryScoped();
      const filePath = path.join(dir, "opencode.json");
      const driver = ProviderDriverKind.make("opencode");
      const local = { slug: "example/local", name: "Local", isCustom: false, capabilities: null };
      const fallback = makeProvider(driver, {
        modelsIncomplete: true,
        models: [{ slug: "default", name: "Default", isCustom: false, capabilities: null }],
      });
      const workspace = {
        cwd: "/project",
        checkedAt: fallback.checkedAt,
        slashCommands: [{ name: "review" }],
        skills: [],
        models: [local],
      };
      const provider = makeProvider(driver, { models: [local], workspaceSnapshots: [workspace] });
      yield* writeProviderStatusCache({ filePath, provider });
      const cached = yield* readProviderStatusCache(filePath);
      assert.isDefined(cached);
      const reloaded = hydrateCachedProvider({
        cachedProvider: cached!,
        fallbackProvider: fallback,
      });
      const checked = mergeProviderSnapshot(reloaded, fallback);
      assert.deepEqual(checked.models, [...fallback.models, local]);
      assert.deepEqual(checked.workspaceSnapshots, [workspace]);
    }),
  );

  it.effect("writes the status without the account identity", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const dir = yield* fs.makeTempDirectoryScoped();
      const filePath = path.join(dir, "status.json");
      const auth = {
        status: "authenticated" as const,
        type: "chatgpt",
        label: "Pro",
        email: "reader@example.com",
        workspaceId: "example-workspace",
        endpoint: "https://example.com",
      };
      const provider = makeProvider(CODEX_DRIVER, {
        auth,
        usageLimits: { checkedAt: "2026-04-11T00:00:00.000Z", windows: [] },
      });
      yield* writeProviderStatusCache({ filePath, provider });
      const raw = yield* fs.readFileString(filePath);
      assert.deepEqual(JSON.parse(raw).auth, { status: "authenticated" });
      assert.deepEqual(JSON.parse(raw).usageLimits, provider.usageLimits);
      assert.deepEqual(provider.auth, auth);

      // Read a file from before account details were excluded from the cache.
      yield* fs.writeFileString(filePath, JSON.stringify(provider));
      assert.deepEqual((yield* readProviderStatusCache(filePath))?.auth, {
        status: "authenticated",
      });
    }),
  );

  it("hydrates cached provider status while preserving current settings-derived models", () => {
    const cachedCodex = makeProvider(CODEX_DRIVER, {
      checkedAt: "2026-04-10T12:00:00.000Z",
      models: [
        {
          slug: "gpt-5-mini",
          name: "GPT-5 Mini",
          isCustom: false,
          capabilities: emptyCapabilities,
        },
      ],
      message: "Cached message",
      skills: [
        {
          name: "github:gh-fix-ci",
          path: "/tmp/skills/gh-fix-ci/SKILL.md",
          enabled: true,
          displayName: "CI Debug",
        },
      ],
    });
    const fallbackCodex = makeProvider(CODEX_DRIVER, {
      models: [
        {
          slug: "gpt-5.4",
          name: "GPT-5.4",
          isCustom: false,
          capabilities: emptyCapabilities,
        },
      ],
      message: "Pending refresh",
    });

    assert.deepStrictEqual(
      hydrateCachedProvider({
        cachedProvider: cachedCodex,
        fallbackProvider: fallbackCodex,
      }),
      {
        ...fallbackCodex,
        models: [
          ...fallbackCodex.models,
          {
            slug: "gpt-5-mini",
            name: "GPT-5 Mini",
            isCustom: false,
            capabilities: emptyCapabilities,
          },
        ],
        installed: cachedCodex.installed,
        version: cachedCodex.version,
        status: cachedCodex.status,
        auth: cachedCodex.auth,
        checkedAt: cachedCodex.checkedAt,
        slashCommands: cachedCodex.slashCommands,
        skills: cachedCodex.skills,
        message: cachedCodex.message,
      },
    );
  });
});
