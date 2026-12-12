import {
  ACP_REGISTRY_LEGACY_SESSION_CURSOR_MAX_LENGTH,
  ACP_REGISTRY_SESSION_CURSOR_MAX_LENGTH,
  AcpRegistryOperationError,
  type AcpRegistryListSessionsResult,
  AcpRegistryProbeResult,
  type AcpRegistryProbeAuthMethod,
  type AcpRegistryProbeModel,
  type ProviderInstanceId,
  type ServerProviderSkill,
  type ServerProviderSlashCommand,
} from "@t3tools/contracts";
import { AcpRegistrySettings } from "../settings.ts";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import type * as EffectAcpErrors from "effect-acp/errors";
import type * as EffectAcpSchema from "effect-acp/compat";

import * as AcpRegistrySupport from "./AcpRegistrySupport.ts";
import {
  findModelConfigOption,
  parseSessionModeState,
} from "@t3tools/provider-acp/server/runtimeModel";
import {
  acpProviderOptionDescriptors,
  flattenSelectChoices,
  isAcpThoughtLevelOption,
} from "@t3tools/provider-acp/server/sessionConfig";
import * as AcpSessionRuntime from "@t3tools/provider-acp/server/AcpSessionRuntime";

const MAX_AUTH_METHODS = 32;
const MAX_MODELS = 256;
const MAX_ID_LENGTH = 128;
const MAX_NAME_LENGTH = 160;
const MAX_DESCRIPTION_LENGTH = 1_024;
const MAX_COMMAND_LINE_LENGTH = 2_048;
// Agents that fetch their catalog after session setup (Qoder CLI, OpenCode) settle it in
// seconds, and agents that load many skills on startup can advertise commands as late.
// The probe session is deleted afterwards, so anything later is lost until a turn runs.
// Large catalogs list well over a hundred models; batches let the picker fill in as they finish.

const boundedText = (value: string, maximumLength: number): string =>
  value.trim().slice(0, maximumLength);

const boundedOpaqueValue = (value: string, maximumLength: number): string | undefined =>
  value.length > 0 && value === value.trim() && value.length <= maximumLength ? value : undefined;

const boundedNonBlankPath = (value: string, maximumLength: number): string | undefined =>
  value.length <= maximumLength && value.trim().length > 0 ? value : undefined;

/**
 * The session's reasoning option with the levels a model advertises in `_meta`, in the
 * shape Grok uses. Null when the model has none, undefined when it says nothing.
 */
function advertisedReasoningEffort(
  option: EffectAcpSchema.SessionConfigOption | undefined,
  meta: Readonly<Record<string, unknown>> | null | undefined,
): AcpRegistryProbeModel["reasoningEffort"] {
  if (option?.type !== "select" || meta == null) return undefined;
  if (meta.supportsReasoningEffort === false) return null;
  if (!Array.isArray(meta.reasoningEfforts)) return undefined;
  const options = meta.reasoningEfforts.flatMap((level: unknown) =>
    typeof level === "object" &&
    level !== null &&
    "value" in level &&
    typeof level.value === "string"
      ? [
          {
            value: level.value,
            name: "label" in level && typeof level.label === "string" ? level.label : level.value,
          },
        ]
      : [],
  );
  const currentValue = typeof meta.reasoningEffort === "string" ? meta.reasoningEffort : "";
  return (
    acpProviderOptionDescriptors({
      configOptions: [{ ...option, options, currentValue }],
      modeState: undefined,
    })[0] ?? null
  );
}

function normalizeAcpRegistryWebUrl(value: string): string | undefined {
  if (value.length > 2_048 || !URL.canParse(value)) return undefined;
  const url = new URL(value);
  return url.protocol === "https:" || url.protocol === "http:" ? url.href : undefined;
}

function normalizedModel(id: string, candidate: AcpRegistryProbeModel): AcpRegistryProbeModel {
  return {
    id,
    name: boundedText(candidate.name, MAX_NAME_LENGTH) || id,
    description:
      candidate.description === null
        ? null
        : boundedText(candidate.description, MAX_DESCRIPTION_LENGTH) || null,
  };
}

function normalizeModels(
  candidates: ReadonlyArray<AcpRegistryProbeModel>,
  currentModelId: string | null,
): ReadonlyArray<AcpRegistryProbeModel> {
  const seen = new Set<string>();
  const models: Array<AcpRegistryProbeModel> = [];
  for (const candidate of candidates) {
    if (models.length === MAX_MODELS) break;
    const id = boundedOpaqueValue(candidate.id, MAX_ID_LENGTH);
    if (id === undefined || seen.has(id)) continue;
    seen.add(id);
    models.push(normalizedModel(id, candidate));
  }
  // Keep the running model visible even when its advertised position exceeds the cap.
  if (currentModelId !== null && models.length === MAX_MODELS && !seen.has(currentModelId)) {
    const current = candidates.find((candidate) => candidate.id === currentModelId);
    if (current !== undefined) {
      models[MAX_MODELS - 1] = normalizedModel(currentModelId, current);
    }
  }
  return models;
}

export interface AcpRegistryAuthSpawnContext {
  readonly command: string;
  readonly args: ReadonlyArray<string>;
}

const SHELL_SAFE_TOKEN = /^[A-Za-z0-9_@%+=:,./-]+$/u;

function shellDisplayToken(token: string): string {
  return SHELL_SAFE_TOKEN.test(token) ? token : `'${token.replaceAll("'", `'\\''`)}'`;
}

function terminalAuthCommand(
  method: Extract<EffectAcpSchema.AuthMethod, { readonly type: "terminal" }>,
  spawn: AcpRegistryAuthSpawnContext,
): string | undefined {
  const environmentPrefix = Object.entries(method.env ?? {}).map(
    ([name, value]) => `${name}=${shellDisplayToken(value)}`,
  );
  const command = [spawn.command, ...spawn.args, ...(method.args ?? [])].map(shellDisplayToken);
  const displayCommand = [...environmentPrefix, ...command].join(" ");
  return displayCommand.length <= MAX_COMMAND_LINE_LENGTH ? displayCommand : undefined;
}

export function normalizeAcpRegistryAuthMethods(
  methods: ReadonlyArray<EffectAcpSchema.AuthMethod> | undefined,
  spawn?: AcpRegistryAuthSpawnContext,
): ReadonlyArray<AcpRegistryProbeAuthMethod> {
  const normalized: Array<AcpRegistryProbeAuthMethod> = [];
  for (const method of methods ?? []) {
    const id = boundedOpaqueValue(method.id, MAX_ID_LENGTH);
    if (id === undefined) continue;
    const type = method.type ?? "agent";
    const envVarNames =
      type === "env_var" && "vars" in method
        ? method.vars
            .flatMap((variable) => {
              const name = boundedOpaqueValue(variable.name, MAX_ID_LENGTH);
              return name === undefined ? [] : [name];
            })
            .slice(0, 16)
        : [];
    const command =
      spawn !== undefined && "type" in method && method.type === "terminal"
        ? terminalAuthCommand(method, spawn)
        : undefined;
    const link =
      type === "env_var" && "link" in method && method.link
        ? normalizeAcpRegistryWebUrl(method.link)
        : undefined;
    normalized.push({
      id,
      name: boundedText(method.name, MAX_NAME_LENGTH) || id,
      description:
        method.description == null
          ? null
          : boundedText(method.description, MAX_DESCRIPTION_LENGTH) || null,
      type,
      ...(command === undefined ? {} : { command }),
      ...(envVarNames.length > 0 ? { envVarNames } : {}),
      ...(link === undefined ? {} : { link }),
    });
    if (normalized.length === MAX_AUTH_METHODS) break;
  }
  return normalized;
}

export interface AcpRegistryAvailableCommands {
  readonly slashCommands: ReadonlyArray<ServerProviderSlashCommand>;
  readonly skills: ReadonlyArray<ServerProviderSkill>;
}

export interface AcpRegistryLiveConfiguration {
  readonly models: ReadonlyArray<AcpRegistryProbeModel>;
  readonly currentModelId: string | null;
  readonly configOptions: AcpRegistryProbeResult["configOptions"];
  readonly modelOptionIds?: NonNullable<AcpRegistryProbeResult["modelOptionIds"]>;
  // A single model from an explicit select is the agent's deliberate catalog
  // (e.g. an entitlement change), not a cold-start placeholder.
  readonly modelsFromModelSelect?: boolean;
}

export function acpRegistryLiveCatalogKey(
  configuration: Pick<AcpRegistryLiveConfiguration, "models" | "modelsFromModelSelect">,
): string {
  if (configuration.models.length === 0) return "";
  return `${configuration.modelsFromModelSelect ? "select" : "list"}:${configuration.models
    .map((model) => `${model.id}\0${model.name}`)
    .join("\u001f")}`;
}

export function normalizeAcpRegistryLiveConfiguration(
  configOptions: ReadonlyArray<EffectAcpSchema.SessionConfigOption>,
  modeState?: Parameters<typeof acpProviderOptionDescriptors>[0]["modeState"],
  modelState?: EffectAcpSchema.SessionModelState | null,
  options?: { readonly includeCatalog?: boolean },
): AcpRegistryLiveConfiguration {
  const modelOption = findModelConfigOption(configOptions);
  const currentModelId =
    modelOption?.type === "select" ? modelOption.currentValue : modelState?.currentModelId;
  const candidates =
    modelOption === undefined
      ? (modelState?.availableModels ?? []).map((model) => ({
          id: model.modelId,
          name: model.name,
          description: model.description ?? null,
        }))
      : flattenSelectChoices(modelOption.options).map((model) => ({
          id: model.value,
          name: model.name,
          description: model.description ?? null,
        }));
  const boundedCurrentModelId =
    currentModelId === undefined
      ? null
      : (boundedOpaqueValue(currentModelId, MAX_ID_LENGTH) ?? null);
  const effortOption =
    configOptions.find((option) => option.category === "thought_level") ??
    configOptions.find(isAcpThoughtLevelOption);
  const models = normalizeModels(candidates, boundedCurrentModelId).map((model) => {
    const reasoningEffort = advertisedReasoningEffort(
      effortOption,
      modelState?.availableModels.find((info) => info.modelId === model.id)?._meta,
    );
    return reasoningEffort === undefined ? model : { ...model, reasoningEffort };
  });
  const descriptors = acpProviderOptionDescriptors({ configOptions, modeState });
  const modelOptionIds = new Set(
    configOptions
      .filter((option) => isAcpThoughtLevelOption(option) || option.category === "model_config")
      .map((option) => option.id),
  );
  const includeCatalog = options?.includeCatalog !== false;
  return {
    models: includeCatalog ? models : [],
    currentModelId: models.some((model) => model.id === boundedCurrentModelId)
      ? boundedCurrentModelId
      : null,
    configOptions: descriptors,
    modelOptionIds: descriptors
      .filter((descriptor) => modelOptionIds.has(descriptor.id))
      .map((descriptor) => descriptor.id),
    modelsFromModelSelect: includeCatalog && modelOption !== undefined,
  };
}

export function normalizeAcpRegistryCommands(
  commands: ReadonlyArray<EffectAcpSchema.AvailableCommand>,
): AcpRegistryAvailableCommands {
  const seen = new Set<string>();
  const slashCommands: Array<ServerProviderSlashCommand> = [];
  const skills: Array<ServerProviderSkill> = [];
  for (const command of commands) {
    const name = boundedOpaqueValue(command.name, MAX_ID_LENGTH);
    if (name === undefined) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const description = boundedText(command.description, MAX_DESCRIPTION_LENGTH);
    const hint = command.input ? boundedText(command.input.hint, MAX_DESCRIPTION_LENGTH) : "";
    const isDollarSkill = name.startsWith("$");
    if (isDollarSkill || command._meta?.["cognition.ai/category"] === "Skills") {
      const skillName = isDollarSkill ? boundedOpaqueValue(name.slice(1), MAX_ID_LENGTH) : name;
      if (skillName === undefined) continue;
      skills.push({
        name: skillName,
        ...(description ? { description } : {}),
        path: `acp://skill/${encodeURIComponent(skillName)}`,
        scope: "agent",
        enabled: true,
      });
    } else {
      slashCommands.push({
        name,
        ...(description ? { description } : {}),
        ...(hint ? { input: { hint } } : {}),
      });
    }
  }
  return { slashCommands, skills };
}

export function acpRegistryProbeResult(
  instanceId: ProviderInstanceId,
  started: AcpSessionRuntime.AcpSessionRuntimeStartResult,
  icon: string | null = null,
  spawn?: AcpRegistryAuthSpawnContext,
  liveConfiguration?: AcpRegistryLiveConfiguration,
): AcpRegistryProbeResult {
  const configuration =
    liveConfiguration ??
    normalizeAcpRegistryLiveConfiguration(
      started.sessionSetupResult.configOptions ?? [],
      parseSessionModeState(started.sessionSetupResult),
      started.sessionSetupResult.models,
    );
  return AcpRegistryProbeResult.make({
    instanceId,
    ready: true,
    icon,
    ...(started.initializeResult.agentInfo?.version?.trim()
      ? { agentVersion: boundedText(started.initializeResult.agentInfo.version, MAX_ID_LENGTH) }
      : {}),
    authMethods: normalizeAcpRegistryAuthMethods(started.initializeResult.authMethods, spawn),
    sessionManagement: {
      canList: started.initializeResult.agentCapabilities?.sessionCapabilities?.list != null,
      canLoad: started.initializeResult.agentCapabilities?.loadSession === true,
      canResume: started.initializeResult.agentCapabilities?.sessionCapabilities?.resume != null,
      canDelete: started.initializeResult.agentCapabilities?.sessionCapabilities?.delete != null,
    },
    ...configuration,
  });
}

export function acpRegistryProbeFailure(
  error: EffectAcpErrors.AcpError,
  authMethods: ReadonlyArray<AcpRegistryProbeAuthMethod> = [],
): AcpRegistryOperationError {
  const detail = error._tag === "AcpTransportError" && error.detail ? error.detail : error.message;
  const authenticationFailed =
    (error._tag === "AcpRequestError" && error.code === -32000) ||
    /\b(?:authenticat(?:e|ed|es|ing|ion)|credentials?|log(?:[\s-]+)?in)\b/iu.test(detail);
  return new AcpRegistryOperationError({
    reason: authenticationFailed ? "authentication_failed" : "probe_failed",
    message: authenticationFailed
      ? "The ACP agent could not complete authentication."
      : "The ACP agent could not create a test session.",
    cause: error,
    ...(authMethods.length > 0 ? { authMethods } : {}),
  });
}

export interface AcpRegistryManagementInput {
  readonly instanceId: ProviderInstanceId;
  readonly settings: AcpRegistrySettings;
  readonly cwd: string;
  readonly environment: NodeJS.ProcessEnv;
}

const MANAGEMENT_TIMEOUT = Duration.seconds(60);

export const makeAcpRegistryManagementRuntime = Effect.fn("AcpRegistryProbe.makeManagementRuntime")(
  function* (input: AcpRegistryManagementInput) {
    const catalog = yield* AcpRegistrySupport.AcpRegistryCatalog;
    const childProcessSpawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const random = yield* SecureRandom.SecureRandom;
    const resolved = yield* catalog
      .resolve(input.settings, input.cwd, input.environment)
      .pipe(Effect.mapError(AcpRegistrySupport.toAcpRegistryOperationError));
    const runtimeContext = yield* Layer.build(
      AcpSessionRuntime.layer({
        spawn: resolved.spawn,
        cwd: input.cwd,
        clientCapabilities: {
          fs: { readTextFile: false, writeTextFile: false },
          terminal: false,
        },
        clientInfo: { name: "t3-code-session-manager", version: "0.0.0" },
        authenticateOnAuthRequired: false,
      }).pipe(
        Layer.provide(
          Layer.mergeAll(
            Layer.succeed(ChildProcessSpawner.ChildProcessSpawner, childProcessSpawner),
            Layer.succeed(SecureRandom.SecureRandom, random),
          ),
        ),
      ),
    );
    const runtime = yield* Effect.service(AcpSessionRuntime.AcpSessionRuntime).pipe(
      Effect.provide(runtimeContext),
    );
    return runtime;
  },
);

function managementFailure(
  operation: "list" | "delete",
  error: EffectAcpErrors.AcpError | AcpRegistryOperationError,
): AcpRegistryOperationError {
  if (error._tag === "AcpRegistryOperationError") return error;
  if (error._tag === "AcpRequestError" && error.code === -32601) {
    if (operation === "list") {
      return new AcpRegistryOperationError({
        reason: "session_list_unsupported",
        message: "The ACP agent does not advertise session listing.",
        cause: error,
      });
    }
    if (operation === "delete") {
      return new AcpRegistryOperationError({
        reason: "session_delete_unsupported",
        message: "The ACP agent does not advertise session deletion.",
        cause: error,
      });
    }
  }
  const classified = acpRegistryProbeFailure(error);
  if (classified.reason === "authentication_failed") return classified;
  return operation === "delete"
    ? new AcpRegistryOperationError({
        reason: "session_delete_failed",
        message: "Could not delete the ACP session.",
        cause: error,
      })
    : classified;
}

export const listAcpRegistrySessions = Effect.fn("AcpRegistryProbe.listSessions")(
  function* (input: AcpRegistryManagementInput & { readonly cursor?: string }) {
    const runtime = yield* makeAcpRegistryManagementRuntime(input);
    const initialized = yield* runtime.initialize();
    const listed = yield* runtime.listSessions(input.cursor);
    // Cursors are opaque, so one that does not fit is rejected rather than altered or dropped.
    if ((listed.nextCursor?.length ?? 0) > ACP_REGISTRY_SESSION_CURSOR_MAX_LENGTH) {
      return yield* new AcpRegistryOperationError({
        reason: "probe_failed",
        message: "The ACP agent returned a session page cursor that is too long.",
      });
    }
    const sessions = listed.sessions.flatMap((session) => {
      const sessionId = boundedOpaqueValue(session.sessionId, 1_024);
      const cwd = boundedNonBlankPath(session.cwd, 4_096);
      if (sessionId === undefined || cwd === undefined) return [];
      return [
        {
          sessionId,
          cwd,
          additionalDirectories: (session.additionalDirectories ?? [])
            .flatMap((directory) => {
              const path = boundedNonBlankPath(directory, 4_096);
              return path === undefined ? [] : [path];
            })
            .slice(0, 32),
          title:
            session.title === undefined || session.title === null
              ? null
              : boundedText(session.title, 1_024) || null,
          updatedAt:
            session.updatedAt === undefined || session.updatedAt === null
              ? null
              : boundedText(session.updatedAt, 128) || null,
          importedThreadId: null,
        },
      ];
    });
    // ACP marks a later page by the presence of `nextCursor`, so an empty one still continues.
    const nextCursor = listed.nextCursor ?? null;
    const isLong =
      nextCursor !== null && nextCursor.length > ACP_REGISTRY_LEGACY_SESSION_CURSOR_MAX_LENGTH;
    // Uncapped: the driver's session pages split a large agent page into list results.
    const result: AcpRegistryListSessionsResult = {
      sessions,
      nextCursor: isLong ? null : nextCursor,
      ...(isLong ? { longNextCursor: nextCursor } : {}),
      canLoad: initialized.agentCapabilities?.loadSession === true,
      canResume: initialized.agentCapabilities?.sessionCapabilities?.resume != null,
      canDelete: initialized.agentCapabilities?.sessionCapabilities?.delete != null,
    };
    return result;
  },
  (effect) =>
    effect.pipe(
      Effect.scoped,
      Effect.timeoutOrElse({
        duration: MANAGEMENT_TIMEOUT,
        orElse: () =>
          Effect.fail(
            new AcpRegistryOperationError({
              reason: "probe_failed",
              message: "The ACP session list request timed out.",
            }),
          ),
      }),
      Effect.mapError((error) => managementFailure("list", error)),
    ),
);

export const deleteAcpRegistrySession = Effect.fn("AcpRegistryProbe.deleteSession")(
  function* (input: AcpRegistryManagementInput & { readonly sessionId: string }) {
    const runtime = yield* makeAcpRegistryManagementRuntime(input);
    yield* runtime.deleteSession(input.sessionId);
  },
  (effect) =>
    effect.pipe(
      Effect.scoped,
      Effect.timeoutOrElse({
        duration: MANAGEMENT_TIMEOUT,
        orElse: () =>
          Effect.fail(
            new AcpRegistryOperationError({
              reason: "session_delete_failed",
              message: "The ACP session delete request timed out.",
            }),
          ),
      }),
      Effect.mapError((error) => managementFailure("delete", error)),
    ),
);
