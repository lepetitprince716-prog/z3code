import {
  ProviderDriverKind,
  type ModelCapabilities,
  type ProviderOptionDescriptor,
  type ServerProviderModel,
  type ServerProviderSkill,
  type ServerProviderSlashCommand,
} from "@t3tools/contracts";
import type { OpenCodeSettings } from "../settings.ts";
import * as Cause from "effect/Cause";
import * as Schema from "effect/Schema";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import { createModelCapabilities, DEFAULT_VARIANT_CHOICE_ID } from "@t3tools/shared/model";
import {
  brokenVersionDetail,
  noCompatibilityPolicy,
  type ProviderCompatibilityLookup,
} from "@t3tools/provider-core/server/compatibility";
import {
  buildServerProvider,
  COMPACT_SLASH_COMMAND,
  nonEmptyTrimmed,
  providerModelsFromSettings,
  type ServerProviderDraft,
} from "@t3tools/provider-core/server/snapshotProbe";
import * as OpenCodeRuntime from "./OpenCodeRuntime.ts";
import type { ProbedOpenCode } from "./versionProbe.ts";
import type { Agent, ProviderListResponse } from "@opencode-ai/sdk/v2";

const OPENCODE_PRESENTATION = {
  displayName: "OpenCode",
  showInteractionModeToggle: false,
} as const;

class OpenCodeProbeError extends Schema.TaggedError<OpenCodeProbeError>()("OpenCodeProbeError", {
  cause: Schema.optional(Schema.Defect()),
  detail: Schema.String,
}) {}

const isOpenCodeProbeError = Schema.is(OpenCodeProbeError);

function normalizeProbeMessage(message: string): string | undefined {
  const trimmed = message.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  if (
    trimmed === "An error occurred in Effect.tryPromise" ||
    trimmed === "An error occurred in Effect.try"
  ) {
    return undefined;
  }
  return trimmed;
}

function normalizedErrorMessage(cause: unknown): string | undefined {
  if (isOpenCodeProbeError(cause)) {
    return normalizeProbeMessage(cause.detail);
  }

  if (!(cause instanceof Error)) {
    return undefined;
  }

  return normalizeProbeMessage(cause.message);
}

function formatOpenCodeProbeError(input: {
  readonly cause: unknown;
  readonly phase: "version" | "inventory";
}): {
  readonly installed: boolean;
  readonly message: string;
} {
  const detail = normalizedErrorMessage(input.cause);
  const lower = detail?.toLowerCase() ?? "";

  if (lower.includes("enoent") || lower.includes("notfound")) {
    return {
      installed: false,
      message: "OpenCode CLI (`opencode`) is not installed or not on PATH.",
    };
  }

  if (lower.includes("quarantine")) {
    return {
      installed: true,
      message:
        "macOS is blocking the OpenCode binary (quarantine). Run `xattr -d com.apple.quarantine $(which opencode)` to fix this.",
    };
  }

  if (lower.includes("invalid code signature") || lower.includes("corrupted")) {
    return {
      installed: true,
      message:
        "macOS killed the OpenCode process due to an invalid code signature. The binary may be corrupted. Try reinstalling OpenCode.",
    };
  }

  const failureLabel =
    input.phase === "inventory"
      ? "Failed to load OpenCode provider inventory"
      : "Failed to execute OpenCode CLI health check";
  return {
    installed: true,
    message: detail ? `${failureLabel}: ${detail}` : `${failureLabel}.`,
  };
}

// The status check owns the span; keep handled failures visible without adding another span.
const logDiscoveryFailure = Effect.fnUntraced(function* (input: {
  readonly phase: "version" | "inventory" | "models";
  readonly version?: string;
  readonly cause?: Cause.Cause<unknown>;
}) {
  const outcome = input.cause ? "failed" : "empty";
  const attributes = {
    provider: "opencode",
    phase: input.phase,
    outcome,
    ...(input.version === undefined ? {} : { version: input.version }),
  };
  yield* Effect.annotateCurrentSpan({
    "discovery.phase": input.phase,
    "discovery.outcome": outcome,
  });
  yield* (
    input.cause
      ? Effect.logWarning("OpenCode discovery failed", input.cause)
      : Effect.logWarning("OpenCode discovery failed")
  ).pipe(Effect.annotateLogs(attributes));
});

function titleCaseSlug(value: string): string {
  const segments: Array<string> = [];
  for (const segment of value.split(/[-_/]+/)) {
    if (segment.length > 0) {
      segments.push(segment.charAt(0).toUpperCase() + segment.slice(1));
    }
  }
  return segments.join(" ");
}

function reasoningVariantLabel(value: string): string {
  return value === "xhigh" ? "Extra High" : titleCaseSlug(value);
}

function inferDefaultVariant(
  providerID: string,
  variants: ReadonlyArray<string>,
): string | undefined {
  if (variants.length === 1) {
    return variants[0];
  }
  if (providerID === "anthropic" || providerID.startsWith("google")) {
    return variants.includes("high") ? "high" : undefined;
  }
  if (providerID === "openai" || providerID === "opencode" || providerID === "opencode-go") {
    return variants.includes("medium") ? "medium" : variants.includes("high") ? "high" : undefined;
  }
  return undefined;
}

/** The Default choice sends no variant, so a user who picked a level can return to OpenCode's own default. */
function openCodeVariantDescriptors(
  providerID: string,
  variants: ReadonlyArray<string>,
): Array<ProviderOptionDescriptor> {
  if (variants.length === 0) return [];
  const inferred = inferDefaultVariant(providerID, variants);
  const options = variants.map((id) => ({
    id,
    label: reasoningVariantLabel(id),
    ...(id === inferred ? { isDefault: true } : {}),
  }));
  return [
    {
      id: "variant",
      label: "Reasoning",
      type: "select",
      options: [{ id: DEFAULT_VARIANT_CHOICE_ID, label: "Default" }, ...options],
      currentValue: DEFAULT_VARIANT_CHOICE_ID,
    },
  ];
}

function inferDefaultAgent(agents: ReadonlyArray<Agent>): string | undefined {
  return agents.find((agent) => agent.name === "build")?.name ?? agents[0]?.name ?? undefined;
}

const DEFAULT_OPENCODE_MODEL_CAPABILITIES: ModelCapabilities = createModelCapabilities({
  optionDescriptors: [
    {
      id: "variant",
      label: "Reasoning",
      type: "select",
      options: [
        { id: "low", label: "Low" },
        { id: "medium", label: "Medium", isDefault: true },
        { id: "high", label: "High" },
        { id: "xhigh", label: "Extra High" },
      ],
      currentValue: "medium",
    },
    {
      id: "agent",
      label: "Agent",
      type: "select",
      options: [
        { id: "build", label: "Build", isDefault: true },
        { id: "plan", label: "Plan" },
      ],
      currentValue: "build",
    },
  ],
});

function openCodeCapabilitiesForModel(input: {
  readonly providerID: string;
  readonly model: ProviderListResponse["all"][number]["models"][string];
  readonly agents: ReadonlyArray<Agent>;
}): ModelCapabilities {
  const variantValues = Object.keys(input.model.variants ?? {});
  const primaryAgents = input.agents.filter(
    (agent) => !agent.hidden && (agent.mode === "primary" || agent.mode === "all"),
  );
  const defaultAgent = inferDefaultAgent(primaryAgents);
  const agentOptions = primaryAgents.map((agent) =>
    defaultAgent === agent.name
      ? { id: agent.name, label: titleCaseSlug(agent.name), isDefault: true as const }
      : { id: agent.name, label: titleCaseSlug(agent.name) },
  );
  return createModelCapabilities({
    optionDescriptors: [
      ...openCodeVariantDescriptors(input.providerID, variantValues),
      ...(agentOptions.length > 0
        ? [
            {
              id: "agent",
              label: "Agent",
              type: "select" as const,
              options: agentOptions,
              ...(defaultAgent ? { currentValue: defaultAgent } : {}),
            },
          ]
        : []),
    ],
  });
}

interface OpenCodeRelease {
  readonly providerID: string;
  readonly id: string;
  readonly family?: string | undefined;
  readonly released?: number | undefined;
  readonly deprecated?: boolean | undefined;
  /** Base input and output price, which a model size keeps when it is renamed. */
  readonly price?: string | undefined;
}

export const openCodePrice = (cost: { readonly input: number; readonly output: number }) =>
  `${cost.input}/${cost.output}`;

/**
 * `claude-opus-5` and `claude-opus-5-5` are one release line; `gemini-4-carbon` is another.
 * A parameter count such as `8b` or `70b` names a size, so it stays in the line.
 */
const releaseLine = (id: string) =>
  id
    .toLowerCase()
    .split(/[-_]/)
    .map((token) => (/^\d+(\.\d+)?[bm]$/.test(token) ? token : token.replace(/[\d.]+/g, "")))
    .join("");

/**
 * One OpenCode family can hold several model sizes, such as Gemini 4 Carbon and Hydrogen.
 * A release is legacy when deprecated, or when its family in the same sub-provider has a
 * newer active release whose id differs only in version or that is sold at the same price.
 */
function markOpenCodeLegacy(
  entries: ReadonlyArray<{
    readonly model: ServerProviderModel;
    readonly release: OpenCodeRelease;
  }>,
): Array<ServerProviderModel> {
  const familyKey = ({ providerID, family }: OpenCodeRelease) =>
    family ? `${providerID}/${family}` : undefined;
  const active = new Map<
    string,
    Array<{ readonly released: number; readonly line: string; readonly price: string | undefined }>
  >();
  for (const { release } of entries) {
    const key = familyKey(release);
    if (key === undefined || release.released === undefined || release.deprecated) continue;
    const releases = active.get(key) ?? [];
    releases.push({
      released: release.released,
      line: releaseLine(release.id),
      price: release.price,
    });
    active.set(key, releases);
  }
  return entries.map(({ model, release }) => {
    const key = familyKey(release);
    const { released, price } = release;
    const line = releaseLine(release.id);
    const superseded =
      key !== undefined &&
      released !== undefined &&
      (active.get(key) ?? []).some(
        (other) =>
          other.released > released &&
          (other.line === line || (price !== undefined && other.price === price)),
      );
    return release.deprecated || superseded ? { ...model, isLegacy: true } : model;
  });
}

function flattenOpenCodeModels(
  input: Pick<OpenCodeRuntime.OpenCodeInventory, "providerList" | "agents">,
): ReadonlyArray<ServerProviderModel> {
  const connected = new Set(input.providerList.connected);
  const entries: Array<{ model: ServerProviderModel; release: OpenCodeRelease }> = [];

  for (const provider of input.providerList.all) {
    if (!connected.has(provider.id)) {
      continue;
    }

    for (const model of Object.values(provider.models)) {
      const name = nonEmptyTrimmed(model.name);
      if (!name) {
        continue;
      }

      const subProvider = nonEmptyTrimmed(provider.name);
      const released = Date.parse(model.release_date);
      entries.push({
        model: {
          slug: `${provider.id}/${model.id}`,
          name,
          ...(subProvider ? { subProvider } : {}),
          isCustom: false,
          capabilities: openCodeCapabilitiesForModel({
            providerID: provider.id,
            model,
            agents: input.agents,
          }),
        },
        release: {
          providerID: provider.id,
          id: model.id,
          family: model.family,
          released: Number.isNaN(released) ? undefined : released,
          deprecated: model.status === "deprecated",
          price: model.cost ? openCodePrice(model.cost) : undefined,
        },
      });
    }
  }

  return markOpenCodeLegacy(entries).toSorted((left, right) => left.name.localeCompare(right.name));
}

export function openCodeProviderModels(
  settings: Pick<OpenCodeSettings, "customModels">,
  catalog: Pick<OpenCodeRuntime.OpenCodeInventory, "providerList" | "agents">,
): ReadonlyArray<ServerProviderModel> {
  return openCodeModelsFromSettings(settings.customModels, flattenOpenCodeModels(catalog));
}

function trimOptional(value: string | null | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : undefined;
}

export function openCodeSkillsToServerProviderSkills(
  input: OpenCodeRuntime.OpenCodeInventory["skills"] | undefined,
): ReadonlyArray<ServerProviderSkill> {
  const skills: ServerProviderSkill[] = [];
  for (const skill of input ?? []) {
    const name = trimOptional(skill.name);
    const path = trimOptional(skill.location);
    if (!name || !path) {
      continue;
    }

    const description = trimOptional(skill.description);
    skills.push({
      name,
      path,
      enabled: true,
      ...(description ? { description, shortDescription: description } : {}),
    });
  }

  return skills.toSorted((left, right) => left.name.localeCompare(right.name));
}

export function openCodeCommandsToServerProviderSlashCommands(
  input: OpenCodeRuntime.OpenCodeInventory["commands"],
): ReadonlyArray<ServerProviderSlashCommand> {
  const commands: ServerProviderSlashCommand[] = [COMPACT_SLASH_COMMAND];
  const names = new Set([COMPACT_SLASH_COMMAND.name]);
  for (const command of input ?? []) {
    const name = trimOptional(command.name);
    if (!name || names.has(name) || command.source === "skill") continue;
    names.add(name);
    const description = trimOptional(command.description);
    const hint = trimOptional(command.hints.join(" "));
    commands.push({
      name,
      ...(description ? { description } : {}),
      ...(hint ? { input: { hint } } : {}),
    });
  }
  return commands;
}

const OPENCODE_DEFAULT_MODEL: ServerProviderModel = {
  slug: "default",
  name: "OpenCode default",
  isCustom: false,
  capabilities: createModelCapabilities({ optionDescriptors: [] }),
  supportsTextGeneration: false,
};

const openCodeModelsFromSettings = (
  custom: OpenCodeSettings["customModels"],
  models: ReadonlyArray<ServerProviderModel> = [],
) =>
  providerModelsFromSettings(
    [OPENCODE_DEFAULT_MODEL, ...models],
    custom,
    DEFAULT_OPENCODE_MODEL_CAPABILITIES,
  );

export const makePendingOpenCodeProvider = Effect.fn(
  "OpencodeProviderStatus.makePendingOpenCodeProvider",
)(function* (openCodeSettings: OpenCodeSettings): Effect.fn.Return<ServerProviderDraft> {
  const checkedAt = yield* Effect.map(DateTime.now, DateTime.formatIso);
  const models = openCodeModelsFromSettings(openCodeSettings.customModels);

  if (!openCodeSettings.enabled) {
    return buildServerProvider({
      presentation: OPENCODE_PRESENTATION,
      enabled: false,
      checkedAt,
      models,
      probe: {
        installed: false,
        version: null,
        status: "warning",
        auth: { status: "unknown" },
        message: "OpenCode is disabled in T3 Code settings.",
      },
    });
  }

  return buildServerProvider({
    presentation: OPENCODE_PRESENTATION,
    enabled: true,
    checkedAt,
    models,
    probe: {
      installed: false,
      version: null,
      status: "warning",
      auth: { status: "unknown" },
      message: "OpenCode provider status has not been checked in this session yet.",
    },
  });
});

export interface OpenCode2Model extends OpenCodeRelease {
  readonly name: string;
  readonly providerName?: string;
  readonly variants: ReadonlyArray<{ readonly id: string }>;
}

// Sub-provider names distinguish overlapping catalog entries.
function subProviderLabelFor(input: {
  readonly providerID: string;
  readonly providerName?: string;
}): string | undefined {
  const label = nonEmptyTrimmed(input.providerName) ?? input.providerID;
  return label.toLowerCase() === OPENCODE_PRESENTATION.displayName.toLowerCase()
    ? undefined
    : label;
}

export interface OpenCode2Workspace {
  readonly skills: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
    readonly path: string;
    readonly description?: string | undefined;
  }>;
  readonly commands: ReadonlyArray<{
    readonly name: string;
    readonly description?: string | undefined;
  }>;
}

export function openCode2SkillsToServerProviderSkills(
  skills: OpenCode2Workspace["skills"],
): ReadonlyArray<ServerProviderSkill> {
  return skills
    .map((skill) => {
      const description = trimOptional(skill.description);
      return {
        name: skill.id,
        path: skill.path,
        enabled: true,
        ...(skill.name === skill.id ? {} : { displayName: skill.name }),
        ...(description ? { description, shortDescription: description } : {}),
      };
    })
    .toSorted((left, right) => left.name.localeCompare(right.name));
}

export function openCode2CommandsToServerProviderSlashCommands(
  commands: OpenCode2Workspace["commands"],
): ReadonlyArray<ServerProviderSlashCommand> {
  const slashCommands: ServerProviderSlashCommand[] = [COMPACT_SLASH_COMMAND];
  const names = new Set([COMPACT_SLASH_COMMAND.name]);
  for (const command of commands) {
    const name = trimOptional(command.name);
    if (!name || names.has(name)) continue;
    names.add(name);
    const description = trimOptional(command.description);
    slashCommands.push({ name, ...(description ? { description } : {}) });
  }
  return slashCommands;
}

// OpenCode has no reviewer; Auto asks like Supervised.
const OPENCODE_2_PRESENTATION = {
  ...OPENCODE_PRESENTATION,
  showInteractionModeToggle: true,
  supportedRuntimeModes: ["approval-required", "auto-accept-edits", "auto", "full-access"],
} as const;

function openCode2ModelCapabilities(model: OpenCode2Model): ModelCapabilities {
  return createModelCapabilities({
    optionDescriptors: openCodeVariantDescriptors(
      model.providerID,
      model.variants.map((variant) => variant.id),
    ),
  });
}

export function openCode2ProviderModels(
  settings: Pick<OpenCodeSettings, "customModels">,
  catalog: ReadonlyArray<OpenCode2Model>,
): ReadonlyArray<ServerProviderModel> {
  return openCodeModelsFromSettings(
    settings.customModels,
    markOpenCodeLegacy(
      catalog.map((model) => {
        const subProvider = subProviderLabelFor(model);
        return {
          model: {
            slug: `${model.providerID}/${model.id}`,
            name: model.name,
            ...(subProvider ? { subProvider } : {}),
            isCustom: false,
            capabilities: openCode2ModelCapabilities(model),
          },
          release: model,
        };
      }),
    ).toSorted((left, right) => left.name.localeCompare(right.name)),
  );
}

export const checkOpenCodeProviderStatus = Effect.fn("checkOpenCodeProviderStatus")(function* (
  settings: OpenCodeSettings,
  probeRuntime: Effect.Effect<ProbedOpenCode, OpenCodeRuntime.OpenCodeRuntimeError>,
  compatibility: ProviderCompatibilityLookup = noCompatibilityPolicy,
): Effect.fn.Return<ServerProviderDraft> {
  if (!settings.enabled) return yield* makePendingOpenCodeProvider(settings);
  const checkedAt = DateTime.formatIso(yield* DateTime.now);
  const models = openCodeModelsFromSettings(settings.customModels);
  const result = yield* Effect.exit(probeRuntime);
  if (result._tag === "Failure") {
    yield* logDiscoveryFailure({ phase: "version", cause: result.cause });
    const failure = formatOpenCodeProbeError({
      cause: new OpenCodeProbeError({
        cause: Cause.squash(result.cause),
        detail: OpenCodeRuntime.openCodeRuntimeErrorDetail(Cause.squash(result.cause)),
      }),
      phase: "version",
    });
    return buildServerProvider({
      presentation: OPENCODE_PRESENTATION,
      enabled: true,
      checkedAt,
      models,
      probe: {
        installed: failure.installed,
        version: null,
        status: "error",
        auth: { status: "unknown" },
        message: failure.message,
      },
    });
  }
  const { generation, version } = result.value;
  const broken = brokenVersionDetail({
    name: "OpenCode",
    version,
    advisory: yield* compatibility(ProviderDriverKind.make("opencode"), version),
  });
  return {
    ...buildServerProvider({
      presentation: generation === "v2" ? OPENCODE_2_PRESENTATION : OPENCODE_PRESENTATION,
      enabled: true,
      checkedAt,
      models,
      slashCommands: [COMPACT_SLASH_COMMAND],
      probe: {
        installed: true,
        version,
        status: broken === undefined ? "ready" : "error",
        auth: { status: "unknown" },
        ...(broken === undefined ? {} : { message: broken }),
      },
    }),
    installedVersion: version,
  };
});

export interface OpenCodeSessionInventory {
  readonly models: ReadonlyArray<ServerProviderModel>;
  readonly skills: ReadonlyArray<ServerProviderSkill>;
  readonly slashCommands: ReadonlyArray<ServerProviderSlashCommand>;
}
