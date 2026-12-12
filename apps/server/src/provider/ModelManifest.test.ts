import { assert, describe, it } from "@effect/vitest";
import { ProviderDriverKind } from "@t3tools/contracts";
import * as ModelManifest from "./ModelManifest.ts";

const CLAUDE_MANIFEST: ModelManifest.ModelManifestData = {
  version: 1,
  currentModels: {},
  providers: {
    claudeAgent: {
      profiles: {
        synthetic: {
          adapter: { claudeCode: { effortMap: { extreme: "high" } } },
        },
      },
      models: [
        {
          slug: "example-model",
          name: "Example Model",
          status: "current",
          profile: "synthetic",
        },
      ],
    },
  },
};

const claude = ProviderDriverKind.make("claudeAgent");

describe("Model manifest catalog", () => {
  it("resolves provider models and their profile adapter metadata", () => {
    const catalog = ModelManifest.resolveProviderCatalog(CLAUDE_MANIFEST, claude);
    assert.deepStrictEqual(catalog?.models, [
      {
        slug: "example-model",
        name: "Example Model",
        status: "current",
        capabilities: null,
        adapter: undefined,
        profileAdapter: { claudeCode: { effortMap: { extreme: "high" } } },
      },
    ]);
  });

  it("rejects missing profiles, duplicate slugs, and defaults outside the catalog", () => {
    const catalog = CLAUDE_MANIFEST.providers!.claudeAgent!;
    for (const invalid of [
      { ...catalog, profiles: {} },
      { ...catalog, models: [...catalog.models, ...catalog.models] },
      { ...catalog, defaults: { chat: "missing-model" } },
    ]) {
      assert.isNull(
        ModelManifest.resolveProviderCatalog(
          { ...CLAUDE_MANIFEST, providers: { claudeAgent: invalid } },
          claude,
        ),
      );
    }
  });

  it("resolves the bundled Claude default to an entry in that catalog", () => {
    const catalog = ModelManifest.resolveProviderCatalog(
      ModelManifest.BUNDLED_MODEL_MANIFEST,
      claude,
    );
    assert.isDefined(catalog?.defaultChatModel);
    assert.include(
      catalog?.models.map((model) => model.slug),
      catalog?.defaultChatModel,
    );
  });
});
