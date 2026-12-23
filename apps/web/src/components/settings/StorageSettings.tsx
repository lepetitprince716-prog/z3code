import type {
  StorageCleanupReport,
  StorageCleanupSettings,
  WorktreeCleanupRules,
} from "@t3tools/contracts";
import { resolvePastedPath } from "@t3tools/shared/path";
import { resolveWorktreeCleanup } from "@t3tools/shared/projectSettings";
import { type ComponentProps, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useAtomValue } from "@effect/atom-react";
import { serverFailureText, thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { formatBytes } from "../../lib/formatBytes";
import { restoreOnEscape } from "../../lib/restoreOnEscape";
import { environmentAtomList, environmentIdsKey } from "../../state/environmentAtomList";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { formatRelativeTimeLabel } from "../../timestampFormat";
import { useNowMinute } from "../../hooks/useNowMinute";
import { useDebouncedValue } from "../../state/queries";
import { AnimatedHeight } from "../AnimatedHeight";
import { Button } from "../ui/button";
import { toastManager } from "../ui/toast";
import { msg, T, useGT, useMessages, Var, plural, part } from "gt-react";
import { useFormattingLocale } from "../../i18n/I18nProvider";
import { m, type MessageResolver } from "../../i18n/messages";

import { DraftInput } from "../ui/draft-input";
import { Switch } from "../ui/switch";
import {
  NumberField,
  NumberFieldDecrement,
  NumberFieldGroup,
  NumberFieldIncrement,
  NumberFieldInput,
} from "../ui/number-field";
import { SettingResetButton, SettingsRow, SettingsSection } from "./settingsLayout";
import { DatabaseStorageNotice } from "./DatabaseStorageNotice";
import { SettingsFold } from "./SettingsFold";
import { SettingsSelect } from "./SettingsSelect";
import { SettingsScopeNotice } from "./SettingsScopeNotice";
import type { ScopedSettingsTarget } from "./scopedSettings";
import { SettingsEmpty } from "./SettingsEmpty";
import { useOnlyWorkstation, useSettingsScope } from "./SettingsScopeContext";
import { useSearchableSetting } from "./settingsSearch";
import {
  useClearScopedSettings,
  useScopedSettings,
  useScopedSettingsMixed,
  useUpdateScopedSettings,
} from "./useScopedSettings";
import { settingsScopeEnvironmentLabel } from "./settingsScopeAxis";
import { commitNumberFieldOnEnter } from "./commitNumberFieldOnEnter";

export function WorktreesDirectoryRow() {
  const setting = useSearchableSetting();
  const gt = useGT();
  const { settingsEnvironments, targets } = useSettingsScope();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const mixed = useScopedSettingsMixed(["worktreesDirectory"]);
  const saved = mixed ? "" : settings.worktreesDirectory;
  if (
    settingsEnvironments.some(
      (environment) =>
        environment.serverConfig?.environment.capabilities.worktreesDirectory !== true,
    )
  )
    return null;
  const scopeKey = targets.map((target) => target.environmentId).join(",");

  return (
    <SettingsRow
      {...setting("storage-worktrees-location")}
      description={gt`For new worktrees, on any drive. Existing ones stay where they are.`}
      wide
      serverScoped
      settingKeys={["worktreesDirectory"]}
      resetAction={
        mixed || settings.worktreesDirectory !== "" ? (
          <SettingResetButton
            ariaLabel={gt`Reset worktree location to default`}
            onClick={() => updateSettings({ worktreesDirectory: "" })}
          />
        ) : null
      }
      control={
        <DraftInput
          key={scopeKey}
          aria-label={gt`Worktree location`}
          className="w-full @min-[32rem]/settings-row:w-64"
          size="sm"
          autoCapitalize="none"
          spellCheck={false}
          placeholder={mixed ? gt`Mixed` : gt`Default`}
          value={saved}
          normalizeDraft={resolvePastedPath}
          onCommit={(next) => {
            const worktreesDirectory = next.trim();
            if (worktreesDirectory !== saved) updateSettings({ worktreesDirectory });
          }}
        />
      }
    />
  );
}

type SaveOptions = Parameters<ReturnType<typeof useUpdateScopedSettings>>[1];

const FIRST_RETENTION_DAYS = 8;
const MAX_RETENTION_DAYS = 3650;

interface RetentionProps {
  readonly label: string;
  readonly minimum: number;
}

/** A cleanup rule deletes things, so switching it on only asks for its age. */
function RetentionControl({
  label,
  value,
  onChange,
  minimum = 1,
}: {
  label: string;
  value: number | null;
  onChange: (value: number | null, onFailed: () => void) => void;
  minimum?: number;
}) {
  const [asking, setAsking] = useState<{ days: number } | null>(null);
  const [draft, setDraft] = useState(value);
  const [savedValue, setSavedValue] = useState(value);
  // Holds an age edited before focus moved to the switch, so switching off never saves it first.
  const [held, setHeld] = useState(false);
  // Hides the age once the rule is switched off, so no blur can save it after null.
  const [switchedOff, setSwitchedOff] = useState(false);
  const [edited, setEdited] = useState(false);
  // Base UI NumberField keeps unparseable text (""/"+") internally, so Escape remounts it.
  const [resetKey, setResetKey] = useState(0);
  if (savedValue !== value) {
    setSavedValue(value);
    setDraft(value);
    setAsking(null);
    setHeld(false);
    setSwitchedOff(false);
  }
  const on = value !== null && !switchedOff;
  if (!on && edited) setEdited(false);
  const row = useRef<HTMLDivElement>(null);
  const ruleSwitch = useRef<HTMLButtonElement>(null);
  const refocusInput = useRef(false);

  const commit = (next: number) => {
    const days = Math.min(MAX_RETENTION_DAYS, Math.max(minimum, Math.round(next)));
    setDraft(days);
    setHeld(false);
    onChange(days, () => {});
  };

  const stopAsking = () => {
    setAsking(null);
    ruleSwitch.current?.focus();
  };

  const switchOff = () => {
    // The age field goes away first, or losing focus to the switch would save what it holds.
    flushSync(() => {
      setDraft(value);
      setHeld(false);
      setSwitchedOff(true);
    });
    ruleSwitch.current?.focus();
    onChange(null, () => setSwitchedOff(false));
  };

  return (
    <div
      ref={row}
      className="flex flex-wrap items-center justify-end gap-3"
      onBlur={(event) => {
        if (event.currentTarget.contains(event.relatedTarget)) return;
        if (held && draft !== null) commit(draft);
      }}
      onKeyDown={(event) =>
        restoreOnEscape(event, held || edited, () => {
          setDraft(value);
          setHeld(false);
          setEdited(false);
          if (edited) {
            refocusInput.current = event.target instanceof HTMLInputElement;
            setResetKey((current) => current + 1);
          }
        })
      }
    >
      {on ? (
        <RetentionField
          key={resetKey}
          label={label}
          minimum={minimum}
          value={draft}
          onValueChange={(next, { reason }) => {
            setDraft(next);
            if (reason === "input-paste") setEdited(true);
          }}
          onValueCommitted={(next, { reason, event }) => {
            setEdited(false);
            if (next === null) setDraft(value);
            else if (
              reason === "input-blur" &&
              event instanceof FocusEvent &&
              event.relatedTarget instanceof Node &&
              row.current?.contains(event.relatedTarget)
            ) {
              setDraft(next);
              setHeld(true);
            } else commit(next);
          }}
          input={{
            ref: (node) => {
              if (!node || !refocusInput.current) return;
              refocusInput.current = false;
              node.focus();
              node.select();
            },
            // Any typed or pasted edit replaces a held age: NumberField commits it on blur itself,
            // and text it cannot parse yet must not leave the held age to be saved.
            onChange: () => {
              setHeld(false);
              setEdited(true);
            },
            onPaste: () => setHeld(false),
            onBlur: () => setEdited(false),
            onKeyDown: commitNumberFieldOnEnter,
          }}
        />
      ) : asking !== null ? (
        <FirstRetentionAge
          label={label}
          minimum={minimum}
          initialDays={asking.days}
          onCancel={stopAsking}
          onTurnOn={(days) => {
            stopAsking();
            onChange(days, () => setAsking({ days }));
          }}
        />
      ) : null}
      <Switch
        ref={ruleSwitch}
        aria-label={label}
        checked={on}
        // Keeps focus in the age field, so switching off never commits an edited age first.
        onMouseDown={(event) => event.preventDefault()}
        onCheckedChange={() => {
          if (on) switchOff();
          else if (asking !== null) stopAsking();
          else setAsking({ days: FIRST_RETENTION_DAYS });
        }}
      />
    </div>
  );
}

function FirstRetentionAge({
  label,
  minimum,
  initialDays,
  onTurnOn,
  onCancel,
}: RetentionProps & {
  readonly initialDays: number;
  readonly onTurnOn: (days: number) => void;
  readonly onCancel: () => void;
}) {
  const [draft, setDraft] = useState<number | null>(initialDays);
  // NumberField reports nothing for text without a number and keeps its last one.
  const [readable, setReadable] = useState(true);
  const days =
    draft === null || !readable
      ? null
      : Math.min(MAX_RETENTION_DAYS, Math.max(minimum, Math.round(draft)));
  const turnOn = () => {
    if (days !== null) onTurnOn(days);
  };
  return (
    <div
      className="flex items-center gap-3"
      onKeyDown={(event) => restoreOnEscape(event, true, onCancel)}
    >
      <RetentionField
        label={label}
        minimum={minimum}
        value={draft}
        onValueChange={(next) => {
          setDraft(next);
          setReadable(true);
        }}
        input={{
          autoFocus: true,
          onChange: (event) => setReadable(/\d/.test(event.currentTarget.value)),
          onKeyDown: (event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing || event.keyCode === 229) {
              return;
            }
            event.preventDefault();
            turnOn();
          },
        }}
      />
      <Button size="sm" disabled={days === null} onClick={turnOn}>
        <T>Turn on</T>
      </Button>
    </div>
  );
}

function RetentionField({
  label,
  minimum,
  value,
  input,
  ...field
}: RetentionProps &
  Pick<ComponentProps<typeof NumberField>, "onValueChange" | "onValueCommitted"> & {
    readonly value: number | null;
    readonly input: ComponentProps<typeof NumberFieldInput>;
  }) {
  const gt = useGT();
  return (
    <NumberField
      value={value}
      min={minimum}
      max={MAX_RETENTION_DAYS}
      step={1}
      size="sm"
      className="w-auto"
      {...field}
    >
      <NumberFieldGroup>
        <NumberFieldDecrement aria-label={gt`Decrease ${{ label }}`} />
        <NumberFieldInput
          {...input}
          aria-label={gt`${{ label }} in days`}
          size={5}
          className="field-sizing-content w-auto min-w-12 grow-0 text-right"
        />
        <span aria-hidden="true" className="self-center pr-2 text-xs">
          {gt`${plural({ count: value ?? 0 }, { one: "day", other: "days" })}`}
        </span>
        <NumberFieldIncrement aria-label={gt`Increase ${{ label }}`} />
      </NumberFieldGroup>
    </NumberField>
  );
}

const KEEP_WHEN_LABELS = {
  "any-local-files": msg("Any local files"),
  "uncommitted-changes": msg("Uncommitted changes"),
  "tracked-changes": msg("Edited tracked files"),
} as const;

const KEEP_WHEN_OPTIONS = ["any-local-files", "uncommitted-changes", "tracked-changes"] as const;

function lastRunSummary(
  entries: readonly { readonly label: string; readonly counts: string }[],
  machineCount: number,
  resolve: MessageResolver = m,
) {
  const first = entries[0];
  if (!first) return "";
  if (machineCount <= 1) return first.counts;
  if (entries.length === machineCount && entries.every((entry) => entry.counts === first.counts)) {
    return resolve(msg`${{ counts: first.counts }} on every workstation`);
  }
  return entries.map((entry) => `${entry.label}: ${entry.counts}`).join(" · ");
}

function CleanupResults({
  report,
  environmentLabel,
}: {
  report: StorageCleanupReport;
  environmentLabel: string;
}) {
  const gt = useGT();
  const messages = useMessages();
  const locale = useFormattingLocale();
  return (
    <>
      {report.entries.map((entry, index) => {
        const name =
          entry.kind === "worktree"
            ? ((entry.threadId === null
                ? entry.path
                : entry.path?.split(/[\\/]/).findLast(Boolean)) ?? gt`Worktrees`)
            : gt`Rotated logs`;
        return (
          <SettingsRow
            key={`${entry.path ?? entry.kind}:${entry.threadId ?? index}`}
            title={<span className="wrap-anywhere select-text">{name}</span>}
            description={
              <span className="block space-y-1 wrap-anywhere select-text">
                <span className={`block ${entry.outcome === "failed" ? "text-destructive" : ""}`}>
                  {serverFailureText(entry.reason, messages)}
                </span>
                {[environmentLabel, entry.projectPath, entry.threadTitle, entry.path]
                  .filter((detail) => detail && detail !== name)
                  .map((detail) => (
                    <span key={detail} className="block">
                      {detail}
                    </span>
                  ))}
              </span>
            }
            control={
              (entry.outcome === "removed" ||
                (entry.outcome === "kept" && entry.bytes !== null)) && (
                <span className="text-xs text-muted-foreground">
                  {[
                    entry.kind !== "worktree" && entry.files !== null
                      ? gt`${plural(
                          { count: entry.files },
                          {
                            one: part`${{ formatted: entry.files.toLocaleString(locale) }} file`,
                            other: part`${{ formatted: entry.files.toLocaleString(locale) }} files`,
                          },
                        )}`
                      : null,
                    entry.bytes !== null ? formatBytes(entry.bytes) : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              )
            }
          />
        );
      })}
      {report.omittedCount > 0 && (
        <p className="px-3 py-2 text-xs text-muted-foreground">
          {gt`${plural(
            { omitted: report.omittedCount },
            {
              one: part`${{ environment: environmentLabel }}: ${{ count: report.omittedCount.toLocaleString(locale) }} more result.`,
              other: part`${{ environment: environmentLabel }}: ${{ count: report.omittedCount.toLocaleString(locale) }} more results.`,
            },
          )}`}
        </p>
      )}
      {report.entries.length === 0 && report.omittedCount === 0 && (
        <p className="px-3 py-2 text-xs text-muted-foreground">
          <T>
            <Var>{environmentLabel}</Var>: Nothing needed cleanup.
          </T>
        </p>
      )}
    </>
  );
}

const storageCleanupReportsAtom = environmentAtomList(
  "web-storage-cleanup-reports",
  (environmentId) => serverEnvironment.storageCleanupReport({ environmentId, input: {} }),
);
const storageCleanupPermissionsAtom = environmentAtomList(
  "web-storage-cleanup-permissions",
  serverEnvironment.runStorageCleanup.permissionAtom,
);

function CleanupSection() {
  const messages = useMessages();
  const setting = useSearchableSetting();
  const gt = useGT();
  const nowMinute = useNowMinute();
  const nowMs = Date.parse(`${nowMinute}:00.000Z`);
  const { connectedEnvironments, settingsEnvironments } = useSettingsScope();
  const [pending, setPending] = useState(false);
  const run = useAtomCommand(serverEnvironment.runStorageCleanup);
  const supported = settingsEnvironments.filter(
    (environment) => environment.serverConfig?.environment.capabilities.storageCleanupRun === true,
  );
  const supportedIds = supported.map(({ environmentId }) => environmentId);
  const reports = useAtomValue(storageCleanupReportsAtom(environmentIdsKey(supportedIds)));
  const permissions = useAtomValue(storageCleanupPermissionsAtom(environmentIdsKey(supportedIds)));
  const state = supportedIds.map((environmentId, index) => {
    const query = reports[index]!;
    return {
      environmentId,
      allowed: permissions[index]!,
      report: query._tag === "Success" ? query.value : null,
      loading: query.waiting,
      failed: query._tag === "Failure",
    };
  });
  const hasRules = supported.some((environment) => {
    const settings = environment.serverConfig?.settings;
    if (!settings) return false;
    const enabled = (rules: WorktreeCleanupRules) =>
      rules.worktreeAfterDays !== null ||
      rules.worktreeSettledAfterDays !== null ||
      rules.worktreeOnMerge ||
      rules.worktreeOnDelete ||
      rules.worktreeUnchanged;
    return (
      settings.storageCleanup.logsAfterDays !== null ||
      enabled(resolveWorktreeCleanup(settings, null)) ||
      Object.values(settings.projectSettingsOverrides).some(
        (override) =>
          override.worktreeCleanup?.mode === "custom" && enabled(override.worktreeCleanup.rules),
      )
    );
  });
  if (supported.length === 0) return null;
  const summaries = supported.map((environment) => {
    const query = state.find((entry) => entry.environmentId === environment.environmentId);
    const report = query?.report ?? null;
    return {
      environment,
      report,
      label: settingsScopeEnvironmentLabel(environment, settingsEnvironments),
      counts: report
        ? report.counts.failed > 0
          ? gt`${{ removed: report.counts.removed }} removed, ${{ kept: report.counts.kept }} kept, ${{ failed: report.counts.failed }} failed`
          : gt`${{ removed: report.counts.removed }} removed, ${{ kept: report.counts.kept }} kept`
        : "",
      description: report
        ? report.counts.failed > 0
          ? gt`${plural(
              { count: report.counts.failed },
              {
                one: part`Last run ${{ when: formatRelativeTimeLabel(report.finishedAt, nowMs, messages) }}. ${{ bytes: formatBytes(report.bytesFreed) }} recovered. ${{ count: report.counts.failed }} item couldn't be removed.`,
                other: part`Last run ${{ when: formatRelativeTimeLabel(report.finishedAt, nowMs, messages) }}. ${{ bytes: formatBytes(report.bytesFreed) }} recovered. ${{ count: report.counts.failed }} items couldn't be removed.`,
              },
            )}`
          : gt`Last run ${{ when: formatRelativeTimeLabel(report.finishedAt, nowMs, messages) }}. ${{ bytes: formatBytes(report.bytesFreed) }} recovered.`
        : query?.failed
          ? gt`Couldn't load the last run.`
          : query?.loading
            ? gt`Loading last run…`
            : gt`Cleanup hasn't run yet.`,
    };
  });
  const deleteNow = async () => {
    if (pending) return;
    setPending(true);
    await Promise.all(
      supported
        .filter((environment) =>
          state.some((entry) => entry.environmentId === environment.environmentId && entry.allowed),
        )
        .map(async (environment) => {
          const result = await run({ environmentId: environment.environmentId, input: {} });
          if (result._tag === "Success") {
            const failures = result.value.entries.filter((entry) => entry.outcome === "failed");
            if (failures.length > 0)
              toastManager.add({
                type: "error",
                title: gt`Cleanup failed on ${{ label: environment.label }}`,
                description: serverFailureText(failures[0]!.reason, m),
              });
          } else if (!isAtomCommandInterrupted(result)) {
            toastManager.add({
              type: "error",
              title: gt`Couldn't run cleanup on ${{ label: environment.label }}`,
              description: thrownErrorMessage(squashAtomCommandFailure(result), m) ?? undefined,
            });
          }
        }),
    ).finally(() => setPending(false));
  };
  return (
    <SettingsSection id="storage-cleanup" title={gt`Cleanup`}>
      <SettingsRow
        {...setting("storage-delete-now")}
        description={
          <span>
            {!hasRules
              ? gt`Turn on a cleanup rule to use this.`
              : summaries.map(({ environment, label, description }) => (
                  <span key={environment.environmentId} className="block">
                    {supported.length > 1 ? `${label}: ` : ""}
                    {description}
                  </span>
                ))}
          </span>
        }
        control={
          <Button
            variant="outline"
            size="sm"
            disabled={
              pending ||
              !hasRules ||
              connectedEnvironments.length === 0 ||
              !state.some((entry) => entry.allowed)
            }
            onClick={() => void deleteNow()}
          >
            {pending ? gt`Deleting…` : gt`Delete now`}
          </Button>
        }
      />
      {summaries.some(({ report }) => report !== null) && (
        <div id="storage-cleanup-last-run">
          <SettingsFold
            title={gt`Last run`}
            summary={lastRunSummary(
              summaries.filter(({ report }) => report !== null),
              settingsEnvironments.length,
              messages,
            )}
          >
            {summaries.map(
              ({ environment, label, report }) =>
                report && (
                  <CleanupResults
                    key={environment.environmentId}
                    report={report}
                    environmentLabel={label}
                  />
                ),
            )}
          </SettingsFold>
        </div>
      )}
    </SettingsSection>
  );
}

function supportsStorageCleanup(
  environments: ReadonlyArray<{
    readonly serverConfig: {
      readonly environment: { readonly capabilities: { readonly storageCleanup?: boolean } };
    } | null;
  }>,
) {
  return environments.every(
    (environment) => environment.serverConfig?.environment.capabilities.storageCleanup === true,
  );
}

/** Narrows a mixed selection to the workstations that support cleanup. */
function StorageCleanupScopeNotice() {
  const gt = useGT();
  const { settingsEnvironments } = useSettingsScope();
  const onlyWorkstation = useOnlyWorkstation();
  if (onlyWorkstation) {
    return (
      <SettingsEmpty
        title={gt`Update z3code on ${{ environment: onlyWorkstation.label }} to use storage cleanup.`}
      />
    );
  }
  return (
    <SettingsScopeNotice
      inline
      target="environment"
      eligibleEnvironmentIds={settingsEnvironments
        .filter(
          (environment) =>
            environment.serverConfig?.environment.capabilities.storageCleanup === true,
        )
        .map((environment) => environment.environmentId)}
    >
      {gt`Update z3code on the selected workstations to use storage cleanup, or choose one that supports it.`}
    </SettingsScopeNotice>
  );
}

export function WorktreeCleanupSection() {
  const messages = useMessages();
  const setting = useSearchableSetting();
  const gt = useGT();
  const { scope, environments, connectedEnvironments, settingsEnvironments, targets, target } =
    useSettingsScope();
  const scopedSettings = useScopedSettings();
  const onlyWorkstation = useOnlyWorkstation();
  const isProjectScope = scope.kind === "project" || scope.kind === "checkout";
  const isOfflineProject = isProjectScope && connectedEnvironments.length === 0;
  const settings = {
    ...scopedSettings.storageCleanup,
    ...resolveWorktreeCleanup(scopedSettings, null),
  };
  const projectMode = (entry: ScopedSettingsTarget | null) =>
    entry?.sources.worktreeCleanup === "project"
      ? (entry.settings.worktreeCleanup?.mode ?? "inherit")
      : "inherit";
  const mode = projectMode(target);
  const mixedModes = targets.some((entry) => projectMode(entry) !== mode);
  const updateSettings = useUpdateScopedSettings();
  const clearSettings = useClearScopedSettings();
  const ruleStatus = (key: keyof StorageCleanupSettings) =>
    targets.some(
      (target) =>
        ({ ...target.settings.storageCleanup, ...resolveWorktreeCleanup(target.settings, null) })[
          key
        ] !== settings[key],
    )
      ? gt`Mixed across selected workstations`
      : undefined;
  const update = (patch: Partial<StorageCleanupSettings>, options?: SaveOptions) =>
    updateSettings({ storageCleanup: patch }, options);
  const updateWorktree = (patch: Partial<WorktreeCleanupRules>, options?: SaveOptions) =>
    isProjectScope
      ? updateSettings({ worktreeCleanup: { mode: "custom", rules: patch } }, options)
      : update(patch, options);

  if (
    isProjectScope &&
    settingsEnvironments.some(
      (environment) =>
        environment.serverConfig?.environment.capabilities.projectWorktreeCleanup !== true,
    )
  ) {
    return (
      <SettingsSection id="storage-worktrees" title={gt`Cleanup`}>
        <SettingsScopeNotice inline target="all">
          {onlyWorkstation
            ? gt`Update z3code on ${{ environment: onlyWorkstation.label }} to set worktree cleanup for a project.`
            : gt`Update z3code on the selected workstations to set worktree cleanup for a project.`}
        </SettingsScopeNotice>
      </SettingsSection>
    );
  }
  if (!supportsStorageCleanup(settingsEnvironments)) {
    return (
      <SettingsSection id="storage-worktrees" title={gt`Cleanup`}>
        <StorageCleanupScopeNotice />
      </SettingsSection>
    );
  }

  return (
    <SettingsSection id="storage-worktrees" title={gt`Cleanup`}>
      <div inert={isOfflineProject} className={isOfflineProject ? "opacity-50" : undefined}>
        {isProjectScope && (
          <SettingsRow
            title={gt`Automatic worktree cleanup`}
            description={
              mode === "off"
                ? gt`Worktrees stay until you delete them.`
                : mode === "custom"
                  ? undefined
                  : onlyWorkstation
                    ? gt`Uses the rules for all projects.`
                    : gt`Uses each workstation's rules.`
            }
            serverScoped
            settingKeys={["worktreeCleanup"]}
            mixed={mixedModes}
            control={
              <SettingsSelect
                label={gt`Automatic worktree cleanup`}
                value={mixedModes ? null : mode}
                options={[
                  { value: "inherit", label: gt`Inherit` },
                  { value: "off", label: gt`Off` },
                  { value: "custom", label: gt`Custom` },
                ]}
                onChange={(next) => {
                  if (next === "inherit") clearSettings(["worktreeCleanup"]);
                  else if (next === "off") updateSettings({ worktreeCleanup: { mode: "off" } });
                  else updateSettings({ worktreeCleanup: { mode: "custom", rules: {} } });
                }}
              />
            }
          />
        )}
        {(!isProjectScope || (!mixedModes && mode === "custom")) && (
          <>
            <SettingsRow
              title={gt`Delete worktrees with deleted threads`}
              status={ruleStatus("worktreeOnDelete")}
              description={
                ruleStatus("worktreeKeepWhen")
                  ? gt`Which local changes keep a worktree differs between these workstations.`
                  : settings.worktreeKeepWhen === "any-local-files"
                    ? gt`Worktrees with any local files stay, except those in node_modules.`
                    : settings.worktreeKeepWhen === "tracked-changes"
                      ? gt`Worktrees with edited tracked files stay. Untracked and ignored files, including .env, are deleted.`
                      : gt`Worktrees with uncommitted changes stay. Ignored files, including .env, are deleted.`
              }
              serverScoped={!isProjectScope}
              control={
                <Switch
                  aria-label={gt`Delete worktrees with deleted threads`}
                  checked={settings.worktreeOnDelete}
                  onCheckedChange={(worktreeOnDelete) => updateWorktree({ worktreeOnDelete })}
                />
              }
            />
            <SettingsRow
              title={gt`Delete merged subagent worktrees`}
              status={ruleStatus("worktreeOnMerge")}
              description={gt`Once their commits are in the default branch.`}
              serverScoped={!isProjectScope}
              control={
                <Switch
                  aria-label={gt`Delete merged subagent worktrees`}
                  checked={settings.worktreeOnMerge}
                  onCheckedChange={(worktreeOnMerge) => updateWorktree({ worktreeOnMerge })}
                />
              }
            />
            <SettingsRow
              title={gt`Delete inactive worktrees`}
              status={ruleStatus("worktreeAfterDays")}
              description={gt`When their threads have been inactive for a while. Branches and conversations stay.`}
              serverScoped={!isProjectScope}
              control={
                <RetentionControl
                  label={gt`Delete inactive worktrees`}
                  value={settings.worktreeAfterDays}
                  onChange={(worktreeAfterDays, onFailed) =>
                    updateWorktree({ worktreeAfterDays }, { onFailed })
                  }
                />
              }
            />
            <SettingsFold
              // The keep-when search result lands on this section, not its row.
              targetIds={["storage-worktrees", setting("storage-worktree-keep-when").id]}
            >
              {settingsEnvironments.length > 0 &&
                settingsEnvironments.every(
                  (environment) =>
                    environment.serverConfig?.environment.capabilities.settledWorktreeCleanup ===
                    true,
                ) && (
                  <SettingsRow
                    title={gt`Delete settled worktrees`}
                    status={[
                      ruleStatus("worktreeSettledAfterDays"),
                      environments.length > settingsEnvironments.length
                        ? gt`Offline workstations will not get this setting`
                        : undefined,
                    ]
                      .filter(Boolean)
                      .join(". ")}
                    description={gt`Days after the thread settles. 0 deletes them at the next cleanup.`}
                    serverScoped={!isProjectScope}
                    control={
                      <RetentionControl
                        label={gt`Delete settled worktrees`}
                        value={settings.worktreeSettledAfterDays}
                        minimum={0}
                        onChange={(worktreeSettledAfterDays, onFailed) =>
                          updateWorktree({ worktreeSettledAfterDays }, { onFailed })
                        }
                      />
                    }
                  />
                )}
              <SettingsRow
                title={gt`Delete unchanged worktrees`}
                status={ruleStatus("worktreeUnchanged")}
                description={gt`Without commits beyond the default branch.`}
                serverScoped={!isProjectScope}
                control={
                  <Switch
                    aria-label={gt`Delete unchanged worktrees`}
                    checked={settings.worktreeUnchanged}
                    onCheckedChange={(worktreeUnchanged) => updateWorktree({ worktreeUnchanged })}
                  />
                }
              />
              {settingsEnvironments.every(
                (environment) =>
                  environment.serverConfig?.environment.capabilities.storageCleanupRun === true,
              ) && (
                <SettingsRow
                  {...setting("storage-worktree-keep-when")}
                  status={ruleStatus("worktreeKeepWhen")}
                  description={
                    settings.worktreeKeepWhen === "any-local-files"
                      ? gt`Includes ignored files, except node_modules.`
                      : settings.worktreeKeepWhen === "tracked-changes"
                        ? gt`Deletes untracked and ignored files, including .env.`
                        : gt`Keeps edits and untracked files. Deletes ignored files, including .env.`
                  }
                  serverScoped={!isProjectScope}
                  control={
                    <SettingsSelect
                      label={gt`Keep worktrees with local changes`}
                      value={ruleStatus("worktreeKeepWhen") ? null : settings.worktreeKeepWhen}
                      options={KEEP_WHEN_OPTIONS.map((value) => ({
                        value,
                        label: messages(KEEP_WHEN_LABELS[value]),
                      }))}
                      onChange={(worktreeKeepWhen) => updateWorktree({ worktreeKeepWhen })}
                    />
                  }
                />
              )}
            </SettingsFold>
          </>
        )}
      </div>
    </SettingsSection>
  );
}

/** Retention for logs and captures, and the manual cleanup run, which covers worktrees too. */
export function StorageCleanupSections() {
  const gt = useGT();
  const { scope, connectedEnvironments, settingsEnvironments, targets } = useSettingsScope();
  const scopedSettings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const settings = scopedSettings.storageCleanup;
  const targetIdsKey = environmentIdsKey(targets.map((target) => target.environmentId).sort());
  const logsMixed =
    targets.length > 1 &&
    targets.some(
      (target) => target.settings.storageCleanup.logsAfterDays !== settings.logsAfterDays,
    );
  const settledLogsStatus = useDebouncedValue(`${targetIdsKey}:${logsMixed}`, 300);
  const logsStatus =
    targets.length > 1 && settledLogsStatus === `${targetIdsKey}:true`
      ? gt`Mixed across selected workstations`
      : undefined;
  if (scope.kind === "project" || scope.kind === "checkout") return null;
  const update = (patch: Partial<StorageCleanupSettings>, options: SaveOptions) =>
    updateSettings({ storageCleanup: patch }, options);
  const databaseStorageNotice = (
    <DatabaseStorageNotice
      environments={connectedEnvironments.filter(
        (environment) =>
          environment.serverConfig?.environment.capabilities.databaseStorage === true,
      )}
    />
  );
  if (!supportsStorageCleanup(settingsEnvironments)) {
    return (
      <>
        <SettingsSection id="storage-artifacts" title={gt`Logs`}>
          <StorageCleanupScopeNotice />
        </SettingsSection>
        {databaseStorageNotice}
      </>
    );
  }

  // Workstations report their databases after the page renders, so the notice goes last to push nothing down.
  return (
    <>
      <SettingsSection id="storage-artifacts" title={gt`Logs`}>
        <AnimatedHeight>
          <SettingsRow
            title={gt`Delete old rotated logs`}
            status={logsStatus}
            description={gt`When they have not been written for a while. Current logs stay.`}
            serverScoped
            control={
              <RetentionControl
                label={gt`Delete old rotated logs`}
                value={settings.logsAfterDays}
                onChange={(logsAfterDays, onFailed) => update({ logsAfterDays }, { onFailed })}
              />
            }
          />
        </AnimatedHeight>
      </SettingsSection>
      <CleanupSection />
      {databaseStorageNotice}
    </>
  );
}
