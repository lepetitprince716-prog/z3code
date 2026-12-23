import {
  ProviderDriverKind,
  ProviderInstanceId,
  type ModelCapabilities,
  type ServerProvider,
  type ServerProviderModel,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { getProviderModelCapabilities, resolveProvidersForThread } from "./providerModels";

const PROVIDER = ProviderDriverKind.make("claudeAgent");

function capabilities(id: string): ModelCapabilities {
  return {
    optionDescriptors: [{ id, label: id, type: "boolean" }],
  };
}

function model(input: {
  slug: string;
  capabilities: ModelCapabilities;
  aliases?: ReadonlyArray<string>;
  isCustom?: boolean;
}): ServerProviderModel {
  return {
    slug: input.slug,
    name: input.slug,
    ...(input.aliases ? { aliases: [...input.aliases] } : {}),
    isCustom: input.isCustom ?? false,
    capabilities: input.capabilities,
  };
}

function agentDescriptor(input: {
  options: ReadonlyArray<{ id: string; isDefault?: true }>;
  currentValue: string;
}) {
  const caps = getProviderModelCapabilities(
    [
      model({
        slug: "synthetic-model",
        capabilities: {
          optionDescriptors: [
            {
              id: "agent",
              label: "Agent",
              type: "select",
              options: input.options.map((option) => ({ ...option, label: option.id })),
              currentValue: input.currentValue,
            },
          ],
        },
      }),
    ],
    "synthetic-model",
    PROVIDER,
  );
  return caps.optionDescriptors?.find((descriptor) => descriptor.id === "agent");
}

describe("getProviderModelCapabilities", () => {
  it("resolves model-declared aliases", () => {
    const aliasCapabilities = capabilities("aliased-option");
    const models = [
      model({
        slug: "synthetic-model",
        aliases: ["Legacy-Synthetic-Model"],
        capabilities: aliasCapabilities,
      }),
    ];

    expect(getProviderModelCapabilities(models, "legacy-synthetic-model", PROVIDER)).toEqual(
      aliasCapabilities,
    );
  });

  it("does not substitute another agent for a hidden plan agent", () => {
    const descriptor = agentDescriptor({
      options: [{ id: "plan", isDefault: true }, { id: "reviewer" }, { id: "writer" }],
      currentValue: "plan",
    });

    expect(descriptor).toMatchObject({ options: [{ id: "reviewer" }, { id: "writer" }] });
    expect(descriptor).not.toHaveProperty("currentValue");
  });

  it("falls back to the declared default agent when plan is hidden", () => {
    const descriptor = agentDescriptor({
      options: [{ id: "plan" }, { id: "reviewer" }, { id: "writer", isDefault: true }],
      currentValue: "plan",
    });

    expect(descriptor?.currentValue).toBe("writer");
  });
});

describe("resolveProvidersForThread", () => {
  const instanceId = ProviderInstanceId.make("codex");
  const machineModel = model({ slug: "gpt-6-sol", capabilities: {} });
  const folderModel = model({ slug: "gpt-6.3-astra", capabilities: capabilities("effort") });
  const otherFolderModel = model({ slug: "team/internal", capabilities: {} });
  const checkedAt = "2026-01-01T00:00:00.000Z";
  const provider: ServerProvider = {
    instanceId,
    driver: ProviderDriverKind.make("codex"),
    enabled: true,
    installed: true,
    version: "1.0.0",
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt,
    models: [machineModel],
    slashCommands: [],
    skills: [],
    workspaceSnapshots: [
      {
        cwd: "/work/read",
        checkedAt,
        slashCommands: [],
        skills: [],
        models: [folderModel, otherFolderModel],
      },
      { cwd: "/work/without", checkedAt, slashCommands: [], skills: [], models: [machineModel] },
      { cwd: "/work/session-only", checkedAt, slashCommands: [], skills: [] },
    ],
  };
  const selection = { instanceId, model: folderModel.slug };
  const modelsIn = (cwd: string | null) =>
    resolveProvidersForThread([provider], cwd, [selection])[0]!.models;

  it("knows the selected model before this folder's list was read, and offers no other", () => {
    for (const cwd of ["/work/unread", "/work/session-only", null]) {
      expect(modelsIn(cwd)).toEqual([machineModel, folderModel]);
    }
  });

  it("believes this folder's own list once it was read", () => {
    expect(modelsIn("/work/without")).toEqual([machineModel]);
    expect(modelsIn("/work/read")).toEqual([folderModel, otherFolderModel]);
  });

  it("keeps the providers as they are when nothing is missing", () => {
    const providers = [provider];
    expect(
      resolveProvidersForThread(providers, "/work/unread", [
        { instanceId, model: machineModel.slug },
        { instanceId: ProviderInstanceId.make("other"), model: folderModel.slug },
        null,
      ]),
    ).toBe(providers);
  });
});
