import {
  DEFAULT_MODEL,
  DEFAULT_MODEL_BY_PROVIDER,
  defaultInstanceIdForDriver,
  ProviderDriverKind,
  type ModelCapabilities,
  type ModelSelection,
  type ProviderInstanceId,
  type ServerProvider,
  type ServerProviderModel,
} from "@t3tools/contracts";
import { resolveProvidersForCwd } from "@t3tools/client-runtime/providerSkills";
import { createModelCapabilities, resolveSelectableModel } from "@t3tools/shared/model";

const EMPTY_CAPABILITIES: ModelCapabilities = createModelCapabilities({
  optionDescriptors: [],
});
const DEFAULT_DRIVER_KIND = ProviderDriverKind.make("codex");
const RUNTIME_MODEL_CATALOG_DRIVERS: ReadonlySet<string> = new Set([
  "codex",
  "opencode",
  "antigravity",
  "pi",
  "acpRegistry",
]);

// These drivers discover models at runtime, so a refresh can briefly omit a model the user chose.
export function hasRuntimeModelCatalog(provider: ProviderDriverKind): boolean {
  return RUNTIME_MODEL_CATALOG_DRIVERS.has(provider);
}

// These markers follow the session's current model rather than naming an unavailable model.
export function isRuntimeModelDefaultAlias(
  provider: ProviderDriverKind,
  model: string | null | undefined,
): boolean {
  return (
    (provider === "antigravity" || provider === "acpRegistry") &&
    model === DEFAULT_MODEL_BY_PROVIDER[provider]
  );
}

// Antigravity lists its default model only as an alias, which a slug lookup would call missing.
export function keepsUnavailableModelOptions(
  provider: ProviderDriverKind,
  model: string | null | undefined,
): boolean {
  return (
    provider !== "antigravity" &&
    !isRuntimeModelDefaultAlias(provider, model) &&
    hasRuntimeModelCatalog(provider)
  );
}

export function formatProviderDriverKindLabel(provider: ProviderDriverKind): string {
  return provider
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

export function getProviderSnapshot(
  providers: ReadonlyArray<ServerProvider>,
  provider: ProviderDriverKind,
): ServerProvider | undefined {
  const defaultInstanceId = defaultInstanceIdForDriver(provider);
  return providers.find((candidate) => candidate.instanceId === defaultInstanceId);
}

/**
 * The providers a thread in this folder sees. A folder's own model list is read only when its picker
 * opens or a session runs there, so until then a selected model that the machine's list lacks comes
 * from the folder it was last read in. The others stay out: a model can be one project's own.
 */
export function resolveProvidersForThread(
  providers: ReadonlyArray<ServerProvider>,
  cwd: string | null,
  selections: ReadonlyArray<ModelSelection | null | undefined>,
): ReadonlyArray<ServerProvider> {
  const folderProviders = resolveProvidersForCwd(providers, cwd);
  const resolved = folderProviders.map((provider) => {
    const catalogs = provider.workspaceSnapshots?.filter((snapshot) => snapshot.models) ?? [];
    if (catalogs.some((snapshot) => snapshot.cwd === cwd)) return provider;
    const missing = new Set<ServerProviderModel>();
    for (const selection of selections) {
      if (
        selection?.instanceId !== provider.instanceId ||
        resolveSelectableModel(provider.driver, selection.model, provider.models) !== null
      ) {
        continue;
      }
      const model = catalogs
        .flatMap((snapshot) => snapshot.models ?? [])
        .findLast((candidate) => candidate.slug === selection.model);
      if (model) missing.add(model);
    }
    return missing.size === 0
      ? provider
      : { ...provider, models: [...provider.models, ...missing] };
  });
  return resolved.every((provider, index) => provider === folderProviders[index])
    ? folderProviders
    : resolved;
}

export function resolveSelectableProvider(
  providers: ReadonlyArray<ServerProvider>,
  provider: ProviderDriverKind | ProviderInstanceId | null | undefined,
): ProviderDriverKind {
  const requestedEntry = providers.find((candidate) => candidate.instanceId === provider);
  if (requestedEntry?.enabled) {
    return requestedEntry.driver;
  }
  return providers.find((candidate) => candidate.enabled)?.driver ?? DEFAULT_DRIVER_KIND;
}

export function getProviderModelCapabilities(
  models: ReadonlyArray<ServerProviderModel>,
  model: string | null | undefined,
  provider: ProviderDriverKind,
  includePlanAgent = false,
): ModelCapabilities {
  const slug = resolveSelectableModel(provider, model, models);
  const selectedModel = models.find((candidate) => candidate.slug === slug);
  const caps = selectedModel?.capabilities ?? EMPTY_CAPABILITIES;
  if (includePlanAgent) {
    return caps;
  }
  return withoutPlanAgentOption(caps);
}

function withoutPlanAgentOption(caps: ModelCapabilities): ModelCapabilities {
  return {
    ...caps,
    optionDescriptors: (caps.optionDescriptors ?? []).flatMap((descriptor) => {
      if (descriptor.type !== "select" || descriptor.id !== "agent") {
        return [descriptor];
      }
      const options = descriptor.options.filter((option) => option.id !== "plan");
      if (options.length === 0) {
        return [];
      }
      const { currentValue: storedValue, ...rest } = descriptor;
      const currentValue =
        storedValue && options.some((option) => option.id === storedValue)
          ? storedValue
          : options.find((option) => option.isDefault)?.id;
      return [{ ...rest, options, ...(currentValue ? { currentValue } : {}) }];
    }),
  };
}

export function getDefaultServerModel(
  providers: ReadonlyArray<ServerProvider>,
  provider: ProviderDriverKind,
): string {
  const models = getProviderSnapshot(providers, provider)?.models ?? [];
  return (
    models.find((model) => model.isDefault && !model.isCustom)?.slug ??
    models.find((model) => !model.isCustom)?.slug ??
    models[0]?.slug ??
    DEFAULT_MODEL_BY_PROVIDER[provider] ??
    DEFAULT_MODEL
  );
}
