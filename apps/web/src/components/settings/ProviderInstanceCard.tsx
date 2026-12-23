import { providerStatusText } from "@t3tools/client-runtime/contract-labels";
import { CheckIcon, LayersIcon, PlusIcon, XIcon } from "lucide-react";
import * as Arr from "effect/Array";
import * as Result from "effect/Result";
import { type ReactNode, useId, useRef, useState } from "react";
import { T, useGT, useMessages } from "gt-react";
import {
  isProviderDriverKind,
  resolveProviderInstanceEnabled,
  type ProviderInstanceConfig,
  type ProviderInstanceEnvironmentVariable,
  type ProviderInstanceId,
  type EnvironmentId,
  type ProviderDriverKind,
  isCredentialVariable,
  type ServerProvider,
  type ServerProviderModel,
} from "@t3tools/contracts";

import {
  type CustomModelDefinition,
  readCustomModelEntries,
  toCustomModelSetting,
} from "@t3tools/shared/model";
import { cn } from "../../lib/utils";
import { useStableCallback } from "../../hooks/useStableCallback";
import { normalizeProviderAccentColor } from "../../providerInstances";
import { Button } from "../ui/button";
import { CodeMarks } from "../ui/code-marks";
import { DraftInput } from "../ui/draft-input";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { Switch } from "../ui/switch";
import { signInCommandOf } from "@t3tools/contracts";
import type { ProviderClientDefinition } from "@t3tools/provider-core/client";
import { ProviderSettingsForm, reconcileRowsDraft, seedRowsDraft } from "./ProviderSettingsForm";
import { ProviderModelsSection } from "./ProviderModelsSection";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { ProviderAccentColorPicker } from "./ProviderAccentColorPicker";
import { RedactedSensitiveText } from "./RedactedSensitiveText";
import { PROVIDER_PRESENTATION } from "../usage/usageProviders";
import { SettingsFoldedText } from "./SettingsFold";
import {
  SettingResetButton,
  SettingsPageContainer,
  SettingsRow,
  SettingsSection,
} from "./settingsLayout";
import { SettingsListRow } from "./SettingsListRow";
import { AcpSessionManagementSection, type AcpSessionProject } from "./AcpSessionManagementSection";
import {
  type CustomModelSave,
  customModelsKey,
  pendingCustomModelSaves,
  settleCustomModelSave,
} from "./customModelSaves.logic";
import {
  PROVIDER_STATUS_STYLES,
  getProviderStatusKey,
  getProviderSummary,
  getProviderVersionLabel,
} from "./providerStatus";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

const ENVIRONMENT_VARIABLE_NAME_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

const ENVIRONMENT_VARIABLE_NAME_PLACEHOLDER = "VARIABLE_NAME";

let environmentVariableDraftId = 0;
let environmentVariableNaming = 0;
const nextEnvironmentVariableNaming = () => environmentVariableNaming++;
const DRAFT_ROW_ID_PREFIX = "provider-env-";
const nextEnvironmentVariableDraftId = () =>
  `${DRAFT_ROW_ID_PREFIX}${environmentVariableDraftId++}`;

type EnvironmentDraftRow = {
  readonly id: string;
  readonly name: string;
  readonly value: ProviderInstanceEnvironmentVariable["value"];
  /** Orders the rows by when they got their name, so a taken name stays with the row that had it. */
  readonly namedAt: number;
};

function makeEnvironmentDraftRow(
  variable: ProviderInstanceEnvironmentVariable,
  index: number,
): EnvironmentDraftRow {
  return {
    id: `${index}:${variable.name}`,
    name: variable.name,
    value: variable.value,
    namedAt: nextEnvironmentVariableNaming(),
  };
}

/** Why a row is not saved, or null. An empty row is still being written. */
function environmentRowProblem(
  row: EnvironmentDraftRow,
  rows: ReadonlyArray<EnvironmentDraftRow>,
): "credential" | "name" | "taken" | null {
  const { name } = row;
  if (isCredentialVariable(name)) return "credential";
  if (ENVIRONMENT_VARIABLE_NAME_PATTERN.test(name))
    return rows.some((other) => other.name === name && other.namedAt < row.namedAt)
      ? "taken"
      : null;
  return name.length > 0 || row.value !== "" ? "name" : null;
}

const toEnvironmentDraftRows = (environment: ReadonlyArray<ProviderInstanceEnvironmentVariable>) =>
  environment.map(makeEnvironmentDraftRow);

function providerEnvironmentsEqual(
  left: ReadonlyArray<ProviderInstanceEnvironmentVariable>,
  right: ReadonlyArray<ProviderInstanceEnvironmentVariable>,
): boolean {
  return (
    left.length === right.length &&
    left.every((variable, index) => {
      const other = right[index];
      return other !== undefined && variable.name === other.name && variable.value === other.value;
    })
  );
}

/** Preserve explicit empty arrays/objects; clearing a custom list differs from selecting driver defaults. */
function nextConfigBlobWithValue(
  config: unknown,
  key: string,
  value: unknown,
): Record<string, unknown> {
  const base: Record<string, unknown> =
    config !== null && typeof config === "object" ? { ...(config as Record<string, unknown>) } : {};
  base[key] = value;
  return base;
}

function deriveProviderModelsForDisplay(input: {
  readonly liveModels: ReadonlyArray<ServerProviderModel> | undefined;
  readonly customModels: ReadonlyArray<CustomModelDefinition>;
}): ReadonlyArray<ServerProviderModel> {
  const liveCustomModelsBySlug = new Map(
    Arr.filterMap(input.liveModels ?? [], (model) =>
      model.isCustom ? Result.succeed([model.slug, model] as const) : Result.failVoid,
    ),
  );
  const serverModels = input.liveModels?.filter((model) => !model.isCustom) ?? [];
  const serverSlugs = new Set(serverModels.map((model) => model.slug));
  const customModels = input.customModels.flatMap((entry) =>
    serverSlugs.has(entry.slug)
      ? []
      : [
          {
            slug: entry.slug,
            name: entry.name,
            isCustom: true,
            capabilities:
              entry.capabilities ?? liveCustomModelsBySlug.get(entry.slug)?.capabilities ?? null,
          },
        ],
  );
  return [...serverModels, ...customModels];
}

function ProviderAuthEmail(props: { readonly email: string | undefined }) {
  const gt = useGT();
  const email = props.email?.trim();
  if (!email) return null;

  return (
    <RedactedSensitiveText
      value={email}
      ariaLabel={gt`Toggle account email visibility`}
      revealTooltip={gt`Click to reveal email`}
      hideTooltip={gt`Click to hide email`}
      className="max-w-full truncate"
    />
  );
}

export function ProviderEnvironmentSection(props: {
  readonly environment: ReadonlyArray<ProviderInstanceEnvironmentVariable>;
  readonly onChange: (environment: ReadonlyArray<ProviderInstanceEnvironmentVariable>) => void;
}) {
  const gt = useGT();
  const problemId = useId();
  const addButton = useRef<HTMLButtonElement>(null);
  const [storedDraft, setDraft] = useState(() =>
    seedRowsDraft(props.environment, toEnvironmentDraftRows),
  );
  let draft = reconcileRowsDraft(
    storedDraft,
    props.environment,
    providerEnvironmentsEqual,
    toEnvironmentDraftRows,
  );
  if (draft.rows !== storedDraft.rows) {
    // Keep rows the server never acknowledged, even across an external reseed.
    const acknowledged = new Set(storedDraft.seen.map((variable) => variable.name));
    const unpublished = storedDraft.rows.filter(
      (row) =>
        row.id.startsWith(DRAFT_ROW_ID_PREFIX) &&
        !acknowledged.has(row.name) &&
        !draft.rows.some((incoming) => incoming.name === row.name),
    );
    if (unpublished.length > 0) draft = { ...draft, rows: [...draft.rows, ...unpublished] };
  }
  if (draft !== storedDraft) setDraft(draft);
  const rows = draft.rows;
  const setRows = (nextRows: ReadonlyArray<EnvironmentDraftRow>) =>
    setDraft({ ...draft, rows: nextRows });

  const publishRows = (nextRows: ReadonlyArray<EnvironmentDraftRow>) => {
    const published: ProviderInstanceEnvironmentVariable[] = nextRows
      .filter((row) => row.name.length > 0 && environmentRowProblem(row, nextRows) === null)
      .map(({ name, value }) => ({ name, value }));
    setDraft({ rows: nextRows, seen: draft.seen, lastPublished: published });
    props.onChange(published);
  };

  const updateVariable = (id: string, patch: Partial<Omit<EnvironmentDraftRow, "id">>) => {
    const nextRows = rows.map((row) =>
      row.id === id
        ? {
            ...row,
            ...patch,
          }
        : row,
    );
    setRows(nextRows);
    publishRows(nextRows);
  };

  const removeVariable = (id: string) => {
    const nextRows = rows.filter((row) => row.id !== id);
    setRows(nextRows);
    publishRows(nextRows);
    addButton.current?.focus();
  };

  const addVariable = () =>
    setRows([
      ...rows,
      {
        id: nextEnvironmentVariableDraftId(),
        name: "",
        value: "",
        namedAt: nextEnvironmentVariableNaming(),
      },
    ]);

  return (
    <SettingsRow
      title={gt`Variables`}
      description={gt`Saved as plain text. Set API keys where z3code starts instead.`}
      control={
        <Button ref={addButton} type="button" size="sm" variant="outline" onClick={addVariable}>
          <PlusIcon />
          <T>Add variable</T>
        </Button>
      }
    >
      {rows.length > 0 ? (
        <div className="mt-2 min-w-0 space-y-2 pb-1">
          {rows.map((variable, index) => {
            const problem = environmentRowProblem(variable, rows);
            return (
              <div key={variable.id}>
                <div className="flex min-w-0 items-center gap-2">
                  <DraftInput
                    size="sm"
                    font="mono"
                    className="min-w-0 flex-1"
                    value={variable.name}
                    onCommit={(name) =>
                      updateVariable(variable.id, {
                        name: name.trim(),
                        namedAt: nextEnvironmentVariableNaming(),
                      })
                    }
                    placeholder={ENVIRONMENT_VARIABLE_NAME_PLACEHOLDER}
                    spellCheck={false}
                    aria-label={gt`Environment variable name ${{ number: index + 1 }}`}
                    aria-invalid={problem !== null || undefined}
                    aria-describedby={problem === null ? undefined : `${problemId}-${index}`}
                    // Only a row that was just added has this kind of id.
                    autoFocus={variable.id.startsWith(DRAFT_ROW_ID_PREFIX)}
                  />
                  <DraftInput
                    size="sm"
                    font="mono"
                    className="min-w-0 flex-1"
                    // Tab has just moved here when the name turns out to be refused, so it stays focusable.
                    readOnly={problem === "credential"}
                    value={variable.value}
                    onCommit={(value) => updateVariable(variable.id, { value })}
                    autoComplete="off"
                    placeholder={gt({
                      context: "placeholder for an environment variable value",
                    })`value`}
                    spellCheck={false}
                    aria-label={gt`Environment variable value ${{ number: index + 1 }}`}
                  />
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost-muted"
                    onClick={() => removeVariable(variable.id)}
                    aria-label={gt`Remove environment variable ${{ name: variable.name || index + 1 }}`}
                  >
                    <XIcon />
                  </Button>
                </div>
                {problem === null ? null : (
                  <p id={`${problemId}-${index}`} className="mt-1 text-xs text-error-foreground">
                    {problem === "credential"
                      ? gt`Not saved. z3code keeps no keys, so set this one where z3code starts.`
                      : problem === "taken"
                        ? gt`Not saved. Another row already sets ${{ name: variable.name }}.`
                        : gt`Not saved. Use only letters, digits and _, and don't start with a digit.`}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      ) : null}
    </SettingsRow>
  );
}

function ProjectOverrideInheritance({
  projectEnabled,
  deviceEnabled,
}: {
  readonly projectEnabled: boolean;
  readonly deviceEnabled: boolean;
}) {
  const gt = useGT();
  const layers = [
    {
      key: "project",
      label: gt({ context: "settings layer" })`Project`,
      enabled: projectEnabled,
      effective: true,
    },
    {
      key: "device",
      label: gt({ context: "settings layer" })`Workstation`,
      enabled: deviceEnabled,
      effective: false,
    },
  ];
  return (
    <Popover>
      <SharedTooltipTrigger
        render={
          <PopoverTrigger
            render={
              <Button
                size="icon-micro"
                variant="ghost-muted"
                aria-label={gt`Overridden for this project. Show where this value comes from`}
              />
            }
          />
        }
        label={
          <>
            <T>Overridden for this project</T>
          </>
        }
      >
        <LayersIcon className="size-3" />
      </SharedTooltipTrigger>
      <PopoverPopup align="end" width="md" padding="none">
        <ol role="list" className="px-3 py-2.5 text-sm">
          {layers.map((layer) => (
            <li
              key={layer.key}
              className={cn(
                "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 rounded-md px-2 py-1",
                layer.effective && "bg-accent",
              )}
            >
              <span
                className={cn(
                  "min-w-0 truncate",
                  layer.effective ? "font-medium text-foreground" : "text-muted-foreground",
                )}
              >
                {layer.label}
              </span>
              <span
                className={cn(
                  "flex items-center gap-1.5",
                  layer.effective ? "text-foreground" : "text-muted-foreground",
                )}
              >
                {layer.enabled
                  ? gt({ context: "setting state" })`On`
                  : gt({ context: "setting state" })`Off`}
                {layer.effective ? (
                  <CheckIcon aria-hidden className="size-3.5 shrink-0" />
                ) : (
                  <span aria-hidden className="size-3.5 shrink-0" />
                )}
              </span>
            </li>
          ))}
        </ol>
      </PopoverPopup>
    </Popover>
  );
}

interface ProjectOverrideControl {
  readonly value: boolean | undefined;
  readonly effectiveEnabled: boolean;
  readonly onChange: (next: boolean) => void;
  readonly onReset: () => void;
}

interface ProviderInstanceCardProps {
  readonly instanceId: ProviderInstanceId;
  readonly instance: ProviderInstanceConfig;
  readonly driverOption: ProviderClientDefinition | undefined;
  readonly liveProvider: ServerProvider | undefined;
  readonly mode: "list" | "editor";
  readonly onOpen?: (() => void) | undefined;
  readonly onBack: () => void;
  /** Buttons for the page header, in editor mode. */
  readonly headerActions?: ReactNode;
  readonly readOnly?: boolean | undefined;
  /** Says why nothing on the page can be changed. */
  readonly readOnlyNotice?: ReactNode;
  readonly canWriteSettings?: boolean;
  readonly onUpdate: (nextInstance: ProviderInstanceConfig) => Promise<boolean>;
  readonly onDelete?: (() => void) | undefined;
  readonly onReset?: (() => void) | undefined;
  /** How to sign in from a terminal, for providers whose CLI has a command for it. */
  readonly signInCommand?: string | null;
  readonly hiddenModels: ReadonlyArray<string>;
  readonly favoriteModels: ReadonlyArray<string>;
  readonly modelOrder: ReadonlyArray<string>;
  readonly onHiddenModelsChange: (
    next: ReadonlyArray<string>,
    affectedModels: ReadonlyArray<string>,
  ) => void;
  readonly onFavoriteModelsChange: (next: ReadonlyArray<string>) => void;
  readonly onToggleFavorite: (model: string) => void;
  readonly onModelOrderChange: (next: ReadonlyArray<string>) => void;
  readonly environmentId?: EnvironmentId | undefined;
  readonly projectOverride?: ProjectOverrideControl | undefined;
  readonly acpProjects?: ReadonlyArray<AcpSessionProject> | undefined;
}

const EMPTY_ACP_PROJECTS: ReadonlyArray<AcpSessionProject> = [];
const NO_CUSTOM_MODELS: ReadonlyArray<CustomModelDefinition> = [];

/**
 * Every custom model save writes the whole list, so the next edit starts from the last list sent
 * until the config stream echoes it, which can land before or after the save's reply.
 */
function useCustomModelSaves(
  stored: ReadonlyArray<CustomModelDefinition>,
  save: (next: ReadonlyArray<CustomModelDefinition>) => Promise<boolean>,
) {
  const [saves, setSaves] = useState<ReadonlyArray<CustomModelSave>>([]);
  const storedKey = customModelsKey(stored);
  const [previousStoredKey, setPreviousStoredKey] = useState(storedKey);
  if (previousStoredKey !== storedKey) {
    setPreviousStoredKey(storedKey);
    // Unchanged contents can match a queued restore, so only a stream change can be an echo.
    setSaves((list) => pendingCustomModelSaves(list, storedKey));
  }
  const current = saves.at(-1)?.models ?? stored;
  const update = useStableCallback(async (next: ReadonlyArray<CustomModelDefinition>) => {
    const sent: CustomModelSave = { models: next, key: customModelsKey(next) };
    setSaves((list) => [...list, sent]);
    const saved = await save(next);
    setSaves((list) => settleCustomModelSave(list, sent, saved));
    return saved;
  });
  return [current, update] as const;
}

/** Unknown drivers stay read-only to preserve fork config. projectOverride switches affect only the
 * project, not instance.enabled. */
export function ProviderInstanceCard({
  instanceId,
  instance,
  driverOption,
  liveProvider,
  mode,
  onOpen,
  onBack,
  headerActions,
  readOnly = false,
  readOnlyNotice,
  canWriteSettings = true,
  onUpdate,
  onDelete,
  onReset,
  signInCommand,
  hiddenModels,
  favoriteModels,
  modelOrder,
  onHiddenModelsChange,
  onFavoriteModelsChange,
  onToggleFavorite,
  onModelOrderChange,
  environmentId,
  acpProjects = EMPTY_ACP_PROJECTS,
  projectOverride,
}: ProviderInstanceCardProps) {
  const gt = useGT();
  const m = useMessages();
  const enabled = projectOverride?.effectiveEnabled ?? resolveProviderInstanceEnabled(instance);
  const effectiveProvider = liveProvider && { ...liveProvider, enabled };
  const compatibility = enabled ? liveProvider?.compatibilityAdvisory : undefined;
  const statusKey = enabled ? getProviderStatusKey(effectiveProvider) : "disabled";
  const summary = enabled
    ? getProviderSummary(effectiveProvider, m)
    : { headline: gt({ context: "provider status" })`Disabled`, detail: null };
  const authEmail = liveProvider?.auth.email?.trim();
  const isAuthenticated = enabled && liveProvider?.auth.status === "authenticated";
  const needsAttention = statusKey === "warning" || statusKey === "error";
  const versionLabel = getProviderVersionLabel(liveProvider?.version);
  const displayName =
    instance.displayName?.trim() || driverOption?.label || String(instance.driver);
  const accentColor = normalizeProviderAccentColor(instance.accentColor);
  const driverKind: ProviderDriverKind | null = isProviderDriverKind(instance.driver)
    ? instance.driver
    : null;
  const storedCustomModels =
    instance.config !== null && typeof instance.config === "object"
      ? (instance.config as Record<string, unknown>).customModels
      : undefined;
  const [customModels, updateCustomModels] = useCustomModelSaves(
    instance.driver === "antigravity"
      ? NO_CUSTOM_MODELS
      : readCustomModelEntries(storedCustomModels),
    (next) => {
      const nextConfig = nextConfigBlobWithValue(
        instance.config,
        "customModels",
        next.map(toCustomModelSetting),
      );
      const { config: _omit, ...rest } = instance;
      return onUpdate({ ...rest, config: nextConfig } as ProviderInstanceConfig);
    },
  );
  const modelsForDisplay = deriveProviderModelsForDisplay({
    liveModels: liveProvider?.models,
    customModels,
  });
  const updateDisplayName = (value: string) => {
    const trimmed = value.trim();
    const { displayName: _omit, ...rest } = instance;
    onUpdate(
      trimmed.length > 0
        ? ({ ...rest, displayName: trimmed } as ProviderInstanceConfig)
        : (rest as ProviderInstanceConfig),
    );
  };

  const updateEnabled = (value: boolean) => {
    if (projectOverride) {
      projectOverride.onChange(value);
      return;
    }
    onUpdate({ ...instance, enabled: value });
  };

  const readsUsage = Object.values(PROVIDER_PRESENTATION).some(
    (presentation) => presentation.driverKind === instance.driver,
  );
  const updateUsageAccess = (allowed: boolean) =>
    onUpdate({ ...instance, usageAccess: allowed ? "allowed" : "denied" });

  const updateAccentColor = (value: string) => {
    const normalized = normalizeProviderAccentColor(value);
    const { accentColor: _omit, ...rest } = instance;
    onUpdate(
      normalized
        ? ({ ...rest, accentColor: normalized } as ProviderInstanceConfig)
        : (rest as ProviderInstanceConfig),
    );
  };

  const updateConfig = (nextConfig: Record<string, unknown> | undefined) => {
    const { config: _omit, ...rest } = instance;
    onUpdate(
      nextConfig !== undefined
        ? ({ ...rest, config: nextConfig } as ProviderInstanceConfig)
        : (rest as ProviderInstanceConfig),
    );
  };

  const updateEnvironment = (environment: ReadonlyArray<ProviderInstanceEnvironmentVariable>) => {
    const cleaned = environment.filter((variable) => variable.name.trim().length > 0);
    const { environment: _omit, ...rest } = instance;
    onUpdate(
      cleaned.length > 0
        ? ({ ...rest, environment: cleaned } as ProviderInstanceConfig)
        : (rest as ProviderInstanceConfig),
    );
  };
  const icon = (
    <ProviderInstanceIcon
      driverKind={driverKind ?? instance.driver}
      displayName={displayName}
      accentColor={accentColor}
      showBadge={Boolean(accentColor)}
      className="size-5"
      iconClassName="size-4 text-foreground"
    />
  );
  const statusDot = needsAttention ? (
    <span
      aria-hidden
      className={cn("size-1.5 shrink-0 rounded-full", PROVIDER_STATUS_STYLES[statusKey].dot)}
    />
  ) : null;
  const compatibilityLabel =
    compatibility?.status === "broken"
      ? gt`Incompatible`
      : compatibility?.status === "unsupported"
        ? gt`Unsupported`
        : compatibility?.status === "graceful"
          ? gt`Limited support`
          : null;

  const enableControl = (
    <>
      {projectOverride?.value !== undefined ? (
        <>
          <ProjectOverrideInheritance
            projectEnabled={projectOverride.value}
            deviceEnabled={resolveProviderInstanceEnabled(instance)}
          />
          <SettingResetButton
            ariaLabel={gt`Reset ${{ provider: displayName }} enablement to default`}
            tooltip={gt`Reset to the workstation setting`}
            disabled={readOnly || !canWriteSettings}
            onClick={projectOverride.onReset}
          />
        </>
      ) : null}
      <Switch
        checked={enabled}
        disabled={
          instance.driver === "grok" ||
          readOnly ||
          (projectOverride !== undefined && !canWriteSettings)
        }
        onCheckedChange={(checked) => updateEnabled(Boolean(checked))}
        aria-label={gt`Enable ${{ provider: displayName }}`}
      />
    </>
  );

  if (mode === "list") {
    return (
      <SettingsListRow
        detailKey={instanceId}
        icon={icon}
        title={displayName}
        dimmed={!enabled}
        subtitle={
          <span aria-live="polite" className="flex min-w-0 items-center gap-1.5">
            {statusDot}
            <span className="truncate">
              {[summary.headline, compatibilityLabel, versionLabel].filter(Boolean).join(" · ")}
            </span>
          </span>
        }
        onOpen={onOpen}
      >
        {enableControl}
      </SettingsListRow>
    );
  }

  const serverMessage = enabled ? liveProvider?.message : undefined;
  const serverText =
    liveProvider?.message == null ? undefined : providerStatusText(liveProvider.message, m);
  const needsSignIn =
    enabled && liveProvider?.installed === true && liveProvider.auth.status === "unauthenticated";
  const loginCommand =
    (instance.driver === "antigravity" ? signInCommandOf(serverMessage ?? null) : null) ??
    (needsSignIn ? signInCommand : null);
  // A second account signs in with a home of its own, and only the server's message names it.
  const homeSignIn =
    needsSignIn && /CODEX_HOME|CLAUDE_CONFIG_DIR/.test(liveProvider.message ?? "")
      ? serverText
      : undefined;
  const signInExplains = homeSignIn !== undefined || (needsSignIn && Boolean(signInCommand));
  const readOnlySection = {
    inert: readOnly,
    "aria-disabled": readOnly || undefined,
    ...(readOnly ? { className: "opacity-50 select-none" } : {}),
  };

  return (
    <SettingsPageContainer
      title={
        <span className="flex min-w-0 items-center gap-2">
          {icon}
          <span className="truncate">{displayName}</span>
        </span>
      }
      onBack={onBack}
      actions={headerActions}
    >
      <SettingsSection title={gt`Status`} hideTitle>
        {readOnly ? readOnlyNotice : null}
        <SettingsRow
          title={
            <span className="flex min-w-0 items-center gap-1.5">
              {statusDot}
              {summary.headline}
            </span>
          }
          description={summary.detail === serverText ? undefined : (summary.detail ?? undefined)}
          status={
            <>
              {isAuthenticated && authEmail ? <ProviderAuthEmail email={authEmail} /> : null}
              {compatibilityLabel ? (
                <div className="text-warning-foreground">{compatibilityLabel}</div>
              ) : null}
              {driverOption?.badgeLabel ? <div>{driverOption.badgeLabel}</div> : null}
            </>
          }
          control={
            <>
              {versionLabel ? (
                <code className="text-xs text-muted-foreground">{versionLabel}</code>
              ) : null}
              {enableControl}
            </>
          }
        >
          {enabled && serverText && !signInExplains ? (
            <SettingsFoldedText summary={gt`Details`}>
              <CodeMarks text={serverText} />
            </SettingsFoldedText>
          ) : null}
        </SettingsRow>
        {homeSignIn !== undefined ? (
          <SettingsRow title={gt`Sign in`} description={<CodeMarks text={homeSignIn} />} />
        ) : loginCommand ? (
          <SettingsRow
            title={gt`Sign in`}
            description={gt`Run this in a terminal on this workstation.`}
          >
            <code className="mt-2 block rounded-md bg-background px-3 py-2 font-mono text-xs wrap-anywhere whitespace-pre-wrap select-text">
              {loginCommand}
            </code>
          </SettingsRow>
        ) : null}
      </SettingsSection>

      <SettingsSection title={gt`General`} hideTitle {...readOnlySection}>
        <SettingsRow
          title={
            <label htmlFor={`provider-instance-${instanceId}-display-name`}>
              <T context="what the user calls a provider">Name</T>
            </label>
          }
          wide
          control={
            <DraftInput
              id={`provider-instance-${instanceId}-display-name`}
              size="sm"
              className="w-full @min-[32rem]/settings-row:w-64"
              value={instance.displayName ?? ""}
              onCommit={updateDisplayName}
              placeholder={driverOption?.label ?? gt`Instance name`}
              spellCheck={false}
            />
          }
        />
        <SettingsRow
          title={gt`Color`}
          description={gt`Tells accounts of the same provider apart.`}
          control={
            <ProviderAccentColorPicker
              layout="inline"
              displayName={displayName}
              value={accentColor}
              onCommit={updateAccentColor}
            />
          }
        />
        {readsUsage ? (
          <SettingsRow
            title={gt`Usage access`}
            description={gt`Usage reads this provider's conversation records on the workstation.`}
            control={
              <Switch
                checked={instance.usageAccess === "allowed"}
                disabled={readOnly}
                onCheckedChange={(checked) => updateUsageAccess(Boolean(checked))}
                aria-label={gt`Usage access for ${{ provider: displayName }}`}
              />
            }
          />
        ) : null}
      </SettingsSection>

      {driverOption !== undefined ? (
        <SettingsSection title={gt`Models`}>
          <ProviderModelsSection
            canManageCustomModels={!readOnly}
            canWritePreferences={canWriteSettings}
            instanceId={instanceId}
            driverKind={driverKind}
            models={modelsForDisplay}
            customModels={customModels}
            hiddenModels={hiddenModels}
            favoriteModels={favoriteModels}
            modelOrder={modelOrder}
            onChange={updateCustomModels}
            onHiddenModelsChange={onHiddenModelsChange}
            onFavoriteModelsChange={onFavoriteModelsChange}
            onToggleFavorite={onToggleFavorite}
            onModelOrderChange={onModelOrderChange}
          />
        </SettingsSection>
      ) : null}

      {environmentId !== undefined &&
      liveProvider?.driver === "acpRegistry" &&
      liveProvider.nativeSessions?.canList === true ? (
        <SettingsSection title={gt`Conversations`} hideTitle>
          <AcpSessionManagementSection
            environmentId={environmentId}
            instanceId={instanceId}
            provider={liveProvider}
            projects={acpProjects}
            readOnly={readOnly}
          />
        </SettingsSection>
      ) : null}

      <SettingsSection
        title={gt({ context: "settings of the provider's command line program" })`Program`}
        {...readOnlySection}
      >
        {driverOption ? (
          <ProviderSettingsForm
            definition={driverOption}
            value={instance.config}
            idPrefix={`provider-instance-${instanceId}`}
            variant="settings"
            onChange={updateConfig}
          />
        ) : (
          <SettingsRow
            title={gt`Unknown provider`}
            description={
              <CodeMarks
                text={
                  instance.driver === "grok" && serverText
                    ? serverText
                    : gt`This version of z3code does not support ${{ driver: `\`${instance.driver}\`` }}. Its settings are kept.`
                }
              />
            }
          />
        )}
        <ProviderEnvironmentSection
          environment={instance.environment ?? []}
          onChange={updateEnvironment}
        />
      </SettingsSection>

      {(onReset || onDelete) && !readOnly ? (
        <SettingsSection title={gt`Remove`} hideTitle>
          {onReset ? (
            <SettingsRow
              title={gt`Reset to defaults`}
              control={
                <Button
                  size="sm"
                  variant="outline"
                  aria-label={gt`Reset ${{ provider: driverOption?.label ?? String(instance.driver) }} provider settings to default`}
                  onClick={onReset}
                >
                  <T context="button, opens a confirmation">Reset…</T>
                </Button>
              }
            />
          ) : null}
          {onDelete ? (
            <SettingsRow
              title={gt`Remove this provider`}
              control={
                <Button
                  size="sm"
                  variant="destructive-outline"
                  aria-label={gt`Delete instance ${{ instanceId }}`}
                  onClick={onDelete}
                >
                  <T context="button, opens a confirmation">Remove…</T>
                </Button>
              }
            />
          ) : null}
        </SettingsSection>
      ) : null}
    </SettingsPageContainer>
  );
}
