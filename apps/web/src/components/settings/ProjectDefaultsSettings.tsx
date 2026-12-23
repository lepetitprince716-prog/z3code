import type { ModelSelection } from "@t3tools/contracts";
import { createModelSelection, pickModelSelection } from "@t3tools/shared/model";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT, useMessages } from "gt-react";

import { useClientSettings } from "../../hooks/useSettings";
import {
  defaultModelSelectionsAreMixed,
  getCustomModelOptionsByInstance,
} from "../../modelSelection";
import { providerInstanceEntriesFor } from "../../providerInstances";
import { useEnvironmentProviders, useEnvironments } from "../../state/environments";
import { EMPTY_SERVER_PROVIDERS } from "../../state/server";
import { resolveEnvModeLabel } from "../BranchToolbar.logic";
import { ProviderModelPicker } from "../chat/ProviderModelPicker";
import { runtimeModeConfig, runtimeModeOptions } from "../chat/runtimeModeConfig";
import { TraitsPicker } from "../chat/TraitsPicker";
import { Switch } from "../ui/switch";
import { toastManager } from "../ui/toast";
import { resolveDefaultModelSettingsPresentation } from "./ProjectDefaultsSettings.logic";
import type { ProjectSettingsCategory } from "./ProjectSettingsPanel";
import { useSearchableSetting } from "./settingsSearch";
import { SettingsSelect } from "./SettingsSelect";
import { useSettingReset } from "./useSettingReset";
import { useOnlyWorkstation, useSettingsScope } from "./SettingsScopeContext";
import {
  SETTINGS_PICKER_TRIGGER,
  SettingResetButton,
  SettingsRow,
  SettingsSection,
} from "./settingsLayout";
import { useScopedModelDisabledReason } from "./useScopedModelAvailability";
import {
  useScopedSettings,
  useScopedSettingsMixed,
  useScopedSettingSource,
  useUpdateScopedSettings,
} from "./useScopedSettings";

export function ProjectDefaultsSettings({ category }: { category: ProjectSettingsCategory }) {
  const searchableSetting = useSearchableSetting();
  const gt = useGT();
  const onlyWorkstation = useOnlyWorkstation();
  const m = useMessages();
  const { scope, target, targets, connectedEnvironments } = useSettingsScope();
  const settings = useScopedSettings();
  const clientSettings = useClientSettings();
  const updateSettings = useUpdateScopedSettings();
  const navigate = useNavigate();
  const { environments } = useEnvironments();
  const providersByEnvironment = useEnvironmentProviders();
  const representative = target
    ? environments.find((environment) => environment.environmentId === target.environmentId)
    : undefined;
  const providers =
    (representative?.serverConfig
      ? providersByEnvironment.get(representative.environmentId)
      : undefined) ?? EMPTY_SERVER_PROVIDERS;
  const entries = providerInstanceEntriesFor(providers, settings, target?.projectId ?? null);
  const presentation = resolveDefaultModelSettingsPresentation(
    {
      entries,
      providers,
      settings,
      projectId: target?.projectId ?? null,
    },
    m,
  );
  const selection = presentation.selection;
  const modelOptions = getCustomModelOptionsByInstance(
    settings,
    providers,
    selection?.instanceId,
    selection?.model,
  );
  const activeEntry = entries.find((entry) => entry.instanceId === selection?.instanceId);
  const mixedModel = defaultModelSelectionsAreMixed(
    clientSettings,
    targets.map((candidate) => ({
      projectId: candidate.projectId,
      settings: candidate.settings,
      providers: providersByEnvironment.get(candidate.environmentId) ?? EMPTY_SERVER_PROVIDERS,
    })),
  );
  const automaticModel =
    targets.length > 0 &&
    targets.every((candidate) => candidate.settings.defaultModelSelection === null);
  const mixedFallback = useScopedSettingsMixed(["fallbackModelSelection"]);
  const fallbackSelection = settings.fallbackModelSelection ?? selection;
  const fallbackEntry = entries.find((entry) => entry.instanceId === fallbackSelection?.instanceId);
  const fallbackModelOptions = getCustomModelOptionsByInstance(
    settings,
    providers,
    fallbackSelection?.instanceId,
    fallbackSelection?.model,
  );
  const mixedPermissions = useScopedSettingsMixed(["defaultRuntimeMode"]);
  const reset = useSettingReset();
  const mixedWorkspace = useScopedSettingsMixed(["defaultThreadEnvMode"]);
  const mixedThin = useScopedSettingsMixed(["thinMode"]);
  const modelSource = useScopedSettingSource(["defaultModelSelection"]);
  const isProjectScope = scope.kind === "project" || scope.kind === "checkout";
  const unavailable = connectedEnvironments.length === 0;
  const effective = target
    ? resolveProjectSettings(target.settings, null, null, null).settings
    : null;

  const modelDisabledReason = useScopedModelDisabledReason(settings, entries);
  const effortDisabledReason = selection
    ? modelDisabledReason(selection.instanceId, selection.model)
    : null;

  const setModel = (value: ModelSelection | null) => {
    const reason = value ? modelDisabledReason(value.instanceId, value.model) : null;
    if (reason) {
      toastManager.add({
        type: "error",
        title: gt`Default model not saved`,
        description: reason,
      });
      return;
    }
    updateSettings({ defaultModelSelection: value });
  };

  const modelRow = (
    <SettingsRow
      serverScoped
      settingKeys={["defaultModelSelection"]}
      mixed={mixedModel}
      id="default-model"
      title={gt`Model`}
      description={
        modelSource !== "project" && automaticModel ? gt`Selected automatically.` : undefined
      }
      status={
        mixedModel
          ? onlyWorkstation
            ? gt`Defaults differ. Choose a shared model to edit effort.`
            : automaticModel
              ? gt`Automatic defaults differ. Select one workstation or choose a shared model to edit effort.`
              : gt`Defaults differ. Select one workstation or choose a shared model to edit effort.`
          : (presentation.providerNote ?? effortDisabledReason)
      }
      resetAction={
        settings.defaultModelSelection !== null ? (
          <SettingResetButton
            ariaLabel={gt`Reset default model to default`}
            onClick={() => setModel(null)}
          />
        ) : null
      }
      control={
        selection ? (
          <div className="flex min-w-0 flex-wrap items-center justify-end gap-1.5">
            <ProviderModelPicker
              environmentId={representative?.environmentId ?? null}
              activeInstanceId={selection.instanceId}
              model={selection.model}
              lockedProvider={null}
              instanceEntries={entries}
              modelOptionsByInstance={modelOptions}
              {...SETTINGS_PICKER_TRIGGER}
              {...(mixedModel
                ? {
                    triggerLabel: automaticModel
                      ? gt`Automatic (mixed)`
                      : gt({ context: "values differ across targets" })`Mixed`,
                  }
                : {})}
              getModelDisabledReason={modelDisabledReason}
              onOpenProviderSetup={(instanceId) => {
                if (representative)
                  void navigate({
                    to: "/settings/providers",
                    search: { environmentId: representative.environmentId, instanceId },
                  });
              }}
              onInstanceModelChange={(instanceId, model) =>
                setModel(pickModelSelection(mixedModel ? null : selection, instanceId, model))
              }
            />
            {!mixedModel && !presentation.providerNote && !effortDisabledReason && activeEntry ? (
              <TraitsPicker
                provider={activeEntry.driverKind}
                models={activeEntry.models}
                model={selection.model}
                modelOptions={selection.options ?? []}
                allowPromptInjectedEffort={false}
                {...SETTINGS_PICKER_TRIGGER}
                onModelOptionsChange={(options) =>
                  setModel(createModelSelection(selection.instanceId, selection.model, options))
                }
              />
            ) : null}
          </div>
        ) : (
          <span className="text-xs text-muted-foreground">
            {mixedModel
              ? gt({ context: "values differ across targets" })`Mixed`
              : gt`No providers available`}
          </span>
        )
      }
    />
  );
  const thinModeRow = (
    <SettingsRow
      serverScoped
      settingKeys={["thinMode"]}
      mixed={mixedThin}
      id={searchableSetting("thin-mode").id}
      title={gt`Thin mode`}
      description={gt`For very large repositories: threads start in the current checkout, and checkpoints, Git status and @ searches skip untracked files.`}
      control={
        <Switch
          aria-label={gt`Thin mode`}
          checked={settings.thinMode}
          onCheckedChange={(thinMode) => updateSettings({ thinMode })}
        />
      }
    />
  );
  const workspaceRow = (
    <SettingsRow
      serverScoped
      settingKeys={["defaultThreadEnvMode"]}
      mixed={mixedWorkspace}
      id={searchableSetting("new-threads").id}
      title={gt`Workspace`}
      description={
        isProjectScope
          ? undefined
          : gt`Where new threads start. Projects and their z3code.json can override it.`
      }
      resetAction={
        !isProjectScope && settings.defaultThreadEnvMode !== null ? (
          <SettingResetButton
            ariaLabel={gt`Reset default workspace to default`}
            onClick={() => updateSettings({ defaultThreadEnvMode: null })}
          />
        ) : null
      }
      control={
        <SettingsSelect
          label={gt`Default workspace`}
          disabled={unavailable || (settings.thinMode && !mixedThin)}
          value={
            mixedWorkspace || mixedThin
              ? null
              : settings.thinMode
                ? "local"
                : (effective?.defaultThreadEnvMode ?? null)
          }
          options={(["local", "worktree"] as const).map((value) => ({
            value,
            label: resolveEnvModeLabel(value, m),
          }))}
          onChange={(defaultThreadEnvMode) => updateSettings({ defaultThreadEnvMode })}
        />
      }
    />
  );

  const fallbackRow = !isProjectScope ? (
    <SettingsRow
      serverScoped
      settingKeys={["fallbackModelSelection"]}
      mixed={mixedFallback}
      {...searchableSetting("fallback-model")}
      description={gt`When the default model's provider is out of usage.`}
      resetAction={
        mixedFallback || settings.fallbackModelSelection !== null ? (
          <SettingResetButton
            ariaLabel={gt`Reset fallback model to default`}
            onClick={() => updateSettings({ fallbackModelSelection: null })}
          />
        ) : null
      }
      control={
        fallbackSelection ? (
          <div className="flex min-w-0 flex-wrap items-center justify-end gap-1.5">
            <ProviderModelPicker
              environmentId={representative?.environmentId ?? null}
              activeInstanceId={fallbackSelection.instanceId}
              model={fallbackSelection.model}
              lockedProvider={null}
              instanceEntries={entries}
              modelOptionsByInstance={fallbackModelOptions}
              {...SETTINGS_PICKER_TRIGGER}
              triggerAriaLabel={gt`Fallback model`}
              {...(mixedFallback
                ? { triggerLabel: gt({ context: "values differ across targets" })`Mixed` }
                : settings.fallbackModelSelection === null
                  ? { triggerLabel: gt({ context: "no fallback model" })`None` }
                  : {})}
              getModelDisabledReason={modelDisabledReason}
              onInstanceModelChange={(instanceId, model) => {
                const reason = modelDisabledReason(instanceId, model);
                if (reason) {
                  toastManager.add({
                    type: "error",
                    title: gt`Fallback model not saved`,
                    description: reason,
                  });
                  return;
                }
                updateSettings({
                  fallbackModelSelection: pickModelSelection(
                    mixedFallback ? null : settings.fallbackModelSelection,
                    instanceId,
                    model,
                  ),
                });
              }}
            />
            {settings.fallbackModelSelection !== null && fallbackEntry && !mixedFallback ? (
              <TraitsPicker
                provider={fallbackEntry.driverKind}
                models={fallbackEntry.models}
                model={fallbackSelection.model}
                modelOptions={fallbackSelection.options ?? []}
                allowPromptInjectedEffort={false}
                {...SETTINGS_PICKER_TRIGGER}
                onModelOptionsChange={(options) =>
                  updateSettings({
                    fallbackModelSelection: createModelSelection(
                      fallbackSelection.instanceId,
                      fallbackSelection.model,
                      options,
                    ),
                  })
                }
              />
            ) : null}
          </div>
        ) : (
          <span className="text-xs text-muted-foreground">
            <T>No providers available</T>
          </span>
        )
      }
    />
  ) : null;

  return (
    <SettingsSection id="project-defaults" title={gt`New threads`}>
      {category === "project" ? (
        <>
          {modelRow}
          {fallbackRow}
          {workspaceRow}
          {thinModeRow}
        </>
      ) : (
        <>
          {modelRow}
          {fallbackRow}
          <SettingsRow
            serverScoped
            settingKeys={["defaultRuntimeMode"]}
            mixed={mixedPermissions}
            {...searchableSetting("default-permissions")}
            resetAction={reset("defaultRuntimeMode", gt`Reset default permissions to default`)}
            control={
              <SettingsSelect
                label={gt`Default permissions`}
                value={mixedPermissions ? null : settings.defaultRuntimeMode}
                options={runtimeModeOptions.map((value) => ({
                  value,
                  icon: runtimeModeConfig[value].icon,
                  label: m(runtimeModeConfig[value].label),
                  description: m(runtimeModeConfig[value].description),
                }))}
                onChange={(defaultRuntimeMode) => updateSettings({ defaultRuntimeMode })}
              />
            }
          />
          {workspaceRow}
          {thinModeRow}
        </>
      )}
    </SettingsSection>
  );
}
