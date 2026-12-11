import * as NodeAssert from "node:assert/strict";
import { describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { OpenCodeSettings } from "../settings.ts";
import type { OpenCodeInventory } from "./OpenCodeRuntime.ts";
import {
  checkOpenCodeProviderStatus,
  openCodeProviderModels,
  openCode2ProviderModels,
  openCodeSkillsToServerProviderSkills,
} from "./status.ts";

const settings = Schema.decodeSync(OpenCodeSettings)({ enabled: true });

describe("OpenCode provider status", () => {
  it.effect("puts the configured CLI default first before a session in both generations", () =>
    Effect.gen(function* () {
      for (const [generation, version] of [
        ["v1", "1.14.19"],
        ["v2", "2.0.18"],
      ] as const) {
        const snapshot = yield* checkOpenCodeProviderStatus(
          { ...settings, customModels: ["example/custom"] },
          Effect.succeed({ generation, version }),
        );
        NodeAssert.equal(snapshot.status, "ready");
        NodeAssert.equal(snapshot.auth.status, "unknown");
        NodeAssert.deepEqual(
          snapshot.models.map((model) => model.slug),
          ["default", "example/custom"],
        );
        if (generation === "v2") {
          NodeAssert.deepEqual(snapshot.supportedRuntimeModes, [
            "approval-required",
            "auto-accept-edits",
            "auto",
            "full-access",
          ]);
          NodeAssert.equal(snapshot.showInteractionModeToggle, true);
        }
      }
    }),
  );

  it.effect("reports a version the policy rates broken as an error", () =>
    Effect.gen(function* () {
      const snapshot = yield* checkOpenCodeProviderStatus(
        settings,
        Effect.succeed({ generation: "v1", version: "1.14.19" }),
        () =>
          Effect.succeed({
            status: "broken",
            message: null,
            recommendedVersion: null,
            recommendedRange: ">=2.0.18",
          }),
      );
      NodeAssert.equal(snapshot.status, "error");
      NodeAssert.match(snapshot.message ?? "", /OpenCode 1\.14\.19 does not work/);
    }),
  );
  it("emits OpenCode variant defaults so trait picker can resolve a visible selection", () => {
    const inventory = {
      providerList: {
        connected: ["openai"],
        all: [
          {
            id: "openai",
            name: "OpenAI",
            models: {
              "gpt-5.4": {
                id: "gpt-5.4",
                name: "GPT-5.4",
                variants: {
                  none: {},
                  low: {},
                  medium: {},
                  high: {},
                  xhigh: {},
                },
              },
            },
          },
        ],
        default: {},
      },
      agents: [
        { name: "build", hidden: false, mode: "primary" },
        { name: "plan", hidden: false, mode: "primary" },
      ],
    };

    const model = openCodeProviderModels(settings, inventory as unknown as OpenCodeInventory).find(
      (entry) => entry.slug === "openai/gpt-5.4",
    );

    NodeAssert.ok(model);
    const variantDescriptor = model.capabilities?.optionDescriptors?.find(
      (descriptor) => descriptor.id === "variant" && descriptor.type === "select",
    );
    NodeAssert.ok(variantDescriptor && variantDescriptor.type === "select");
    NodeAssert.equal(
      variantDescriptor.options.find((option) => option.isDefault === true)?.id,
      "medium",
    );
    NodeAssert.equal(
      variantDescriptor.options.find((option) => option.id === "xhigh")?.label,
      "Extra High",
    );
    const agentDescriptor = model.capabilities?.optionDescriptors?.find(
      (descriptor) => descriptor.id === "agent" && descriptor.type === "select",
    );
    NodeAssert.ok(agentDescriptor && agentDescriptor.type === "select");
    NodeAssert.equal(
      agentDescriptor.options.find((option) => option.isDefault === true)?.id,
      "build",
    );
  });

  it("includes OpenCode skills in the provider snapshot", () => {
    const inventory = {
      providerList: {
        connected: ["openai"],
        all: [
          {
            id: "openai",
            name: "OpenAI",
            models: {
              "gpt-5.4": {
                id: "gpt-5.4",
                name: "GPT-5.4",
                variants: {},
              },
            },
          },
        ],
        default: {},
      },
      agents: [],
      skills: [
        {
          name: "openclaw-review",
          description: "Review OpenClaw workflow changes.",
          location: "/project/.agents/skills/openclaw-review/SKILL.md",
        },
        {
          name: "openclaw-triage",
          description: "Triage OpenClaw routing issues.",
          location: "/project/.agents/skills/openclaw-triage/SKILL.md",
        },
        {
          name: "missing-location",
          description: "This incomplete SDK row should be skipped.",
          location: "",
        },
      ],
    };

    const skills = openCodeSkillsToServerProviderSkills(inventory.skills);

    NodeAssert.deepEqual(
      skills.map((skill) => ({
        name: skill.name,
        path: skill.path,
        enabled: skill.enabled,
        shortDescription: skill.shortDescription,
      })),
      [
        {
          name: "openclaw-review",
          path: "/project/.agents/skills/openclaw-review/SKILL.md",
          enabled: true,
          shortDescription: "Review OpenClaw workflow changes.",
        },
        {
          name: "openclaw-triage",
          path: "/project/.agents/skills/openclaw-triage/SKILL.md",
          enabled: true,
          shortDescription: "Triage OpenClaw routing issues.",
        },
      ],
    );
  });

  it("marks older releases of a family and deprecated models as legacy", () => {
    const releases = [
      ["opencode", "opus-4-5", "claude-opus", "2025-11-24", "active"],
      ["opencode", "opus-5-5", "claude-opus", "2026-09-22", "active"],
      ["opencode", "opus-preview", "claude-opus", "2026-10-01", "deprecated"],
      ["opencode", "flash", "flash", "2026-09-10", "active"],
      ["opencode", "flash-free", "flash", "2026-09-10", "active"],
      ["opencode", "big-pickle", undefined, "2025-10-17", "active"],
      ["openrouter", "opus-4-5", "claude-opus", "2025-11-24", "active"],
      ["opencode", "gemini-4-argon", "gemini", "2026-10-13", "active", [2, 10]],
      ["opencode", "gemini-4-carbon", "gemini", "2026-11-10", "active", [2, 10]],
      ["opencode", "gemini-4-hydrogen", "gemini", "2026-11-12", "active", [1.5, 7.5]],
      ["opencode", "muse-wonder-1.0", "muse", "2026-10-12", "active", [4, 20]],
      ["opencode", "muse-ember-1.0", "muse", "2026-11-09", "active", [0.1, 0.5]],
      ["opencode", "llama-3.1-8b", "llama", "2026-07-23", "active", [0.05, 0.08]],
      ["opencode", "llama-3.3-70b", "llama", "2026-12-06", "active", [0.6, 0.8]],
    ] as const;
    const legacySlugs = (
      models: ReadonlyArray<{ readonly slug: string; readonly isLegacy?: boolean | undefined }>,
    ) =>
      models
        .filter((model) => model.isLegacy)
        .map((model) => model.slug)
        .toSorted();
    // One OpenCode `family` can hold several model sizes: Carbon replaces Argon at its price,
    // while Hydrogen, Wonder, Ember and the 8b and 70b Llamas are other sizes.
    const expected = ["opencode/gemini-4-argon", "opencode/opus-4-5", "opencode/opus-preview"];

    const inventory = {
      providerList: {
        connected: ["opencode", "openrouter"],
        all: ["opencode", "openrouter"].map((providerID) => ({
          id: providerID,
          name: providerID,
          models: Object.fromEntries(
            releases
              .filter(([provider]) => provider === providerID)
              .map(([, id, family, releaseDate, status, cost]) => [
                id,
                {
                  id,
                  name: id,
                  family,
                  release_date: releaseDate,
                  status,
                  variants: {},
                  ...(cost ? { cost: { input: cost[0], output: cost[1] } } : {}),
                },
              ]),
          ),
        })),
        default: {},
      },
      agents: [],
    };
    NodeAssert.deepEqual(
      legacySlugs(openCodeProviderModels(settings, inventory as unknown as OpenCodeInventory)),
      expected,
    );

    const openCode2 = openCode2ProviderModels(
      settings,
      releases.map(([providerID, id, family, releaseDate, status, cost]) => ({
        providerID,
        id,
        name: id,
        variants: [],
        family,
        released: Date.parse(releaseDate),
        deprecated: status === "deprecated",
        ...(cost ? { price: `${cost[0]}/${cost[1]}` } : {}),
      })),
    );
    NodeAssert.deepEqual(legacySlugs(openCode2), expected);
  });
});
