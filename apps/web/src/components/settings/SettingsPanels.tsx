import { NotificationSettings } from "./NotificationSettings";
import { SidebarNavigationSettings } from "./SidebarNavigationSettings";
import { useHiddenNavigationEntries } from "../../hooks/useHiddenNavigationEntries";
import { msg, T, useGT, useMessages, type Msg } from "gt-react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useRef, useState } from "react";
import {
  IDLE_COMPACTION_MODES,
  type IdleCompactionMode,
  globalIdleCompaction,
  ProviderDriverKind,
  type ProviderInstanceId,
  type SidebarProjectGroupingMode,
} from "@t3tools/contracts";
import {
  DEFAULT_UNIFIED_SETTINGS,
  MAX_SIDEBAR_AUTO_SETTLE_AFTER_DAYS,
  MIN_SIDEBAR_AUTO_SETTLE_AFTER_DAYS,
  type ResponseStreamingMode,
  SidebarProjectSortOrder,
  ScreenReaderAnnouncements,
  ToolCallVisibility,
} from "@t3tools/contracts/settings";

import { createModelSelection, pickModelSelection } from "@t3tools/shared/model";
import * as Equal from "effect/Equal";

import { AboutVersionTitle } from "./AboutVersionTitle";
import { ProviderModelPicker } from "../chat/ProviderModelPicker";
import { TraitsPicker } from "../chat/TraitsPicker";
import {
  readAppearanceModePreference,
  readThemeHalves,
  readThemePreference,
  useTheme,
} from "../../hooks/useTheme";
import {
  useScopedSettings,
  useScopedSettingsMixed,
  useUpdateScopedSettings,
} from "./useScopedSettings";
import { useScopedModelDisabledReason } from "./useScopedModelAvailability";
import { useOptionalSettingsScope, useSettingsScope } from "./SettingsScopeContext";
import { BrowserSettings } from "./BrowserSettings";
import { scopedIdleCompaction } from "./scopedSettings";
import { ProjectDefaultsSettings } from "./ProjectDefaultsSettings";
import { ThreadTitleInstructionsSettings } from "./ThreadTitleInstructionsSettings";
import { ThinkingTranslationSettings } from "./ThinkingTranslationSettings";
import { SnoozePresetsRow, sameSnoozePresets } from "./SnoozePresetsSettings";
import {
  getTextGenerationModelOptionsByInstance,
  resolveAppModelSelectionState,
  selectsPlanAgent,
} from "../../modelSelection";
import { useTextGenerationTargets } from "../../textGenerators";
import { ensureLocalApi, readLocalApi } from "../../localApi";
import { isDefaultSidebarRowLayout, resolveSidebarRowLayout } from "../sidebar/sidebarRowLayout";
import {
  isDefaultThreadDetailsOrder,
  isDefaultThreadDetailsVisibility,
  resolveThreadDetailsOrder,
  resolveThreadDetailsVisibility,
  RESET_THREAD_DETAILS_ITEMS,
} from "../chat/threadDetailsItems";
import { isMacPlatform } from "../../lib/utils";
import { useEnvironmentProviders, usePrimaryEnvironmentId } from "../../state/environments";
import { EMPTY_SERVER_PROVIDERS } from "../../state/server";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Switch } from "../ui/switch";
import { ScopedSwitch } from "./ScopedSwitch";
import { stackedThreadToast, toastManager } from "../ui/toast";

import {
  autoSettleDaysField,
  cancelAutoSettleDaysField,
  commitAutoSettleDaysField,
  editAutoSettleDaysField,
  failAutoSettleDaysField,
  getChangedTypographySettingLabels,
  hasChangedBackgroundActivitySettings,
  isProjectGroupingEnabled,
  projectGroupingModeFromToggle,
  readLastEnabledProjectGroupingMode,
  rememberEnabledProjectGroupingMode,
  syncAutoSettleDaysField,
} from "./SettingsPanels.logic";
import {
  SETTINGS_PICKER_TRIGGER_CLASSNAME,
  SettingResetButton,
  SettingsPageContainer,
  SettingsRow,
  SettingsSection,
} from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
import { nativeLanguageName, SYSTEM_LANGUAGE } from "@t3tools/client-runtime/locales";
import { SUPPORTED_LOCALES } from "../../i18n/locales";
import { BackgroundActivitySettingsRow } from "./BackgroundActivitySettings";
import { SessionLifecycleSettings } from "./SessionLifecycleSettings";
import { LidSleepSettings } from "./LidSleepSettings";
import { SettingsFold } from "./SettingsFold";
import { SettingsSelect } from "./SettingsSelect";
import { useSettingReset } from "./useSettingReset";
import { StorageCleanupSections } from "./StorageSettings";

const RESPONSE_STREAMING_MODE_LABELS: Record<ResponseStreamingMode, string> = {
  turn: msg("Wait for the full response"),
  paragraph: msg("Show finished paragraphs"),
};

const RESPONSE_STREAMING_MODE_DESCRIPTIONS: Record<ResponseStreamingMode, string> = {
  turn: msg("Text appears once the agent finishes its turn."),
  paragraph: msg("Each paragraph or code block appears as soon as it is complete."),
};

const SIDEBAR_PROJECT_SORT_ORDER_LABELS: Record<SidebarProjectSortOrder, string> = {
  updated_at: msg("Last user message"),
  created_at: msg("Created at"),
  manual: msg("Manual"),
};

const TIMESTAMP_FORMAT_LABELS = {
  locale: msg("System default"),
  "12-hour": msg("12-hour"),
  "24-hour": msg("24-hour"),
};

const DEFAULT_DRIVER_KIND = ProviderDriverKind.make("codex");

export function useSettingsRestore(onRestored?: () => void) {
  const messages = useMessages();
  const gt = useGT();
  const [hiddenNavigationEntries, setHiddenNavigationEntries] = useHiddenNavigationEntries();
  const {
    theme,
    setTheme,
    followSystem,
    setFollowSystem,
    setThemeHalf,
    clearThemeHalves,
    themeHalves,
  } = useTheme();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();

  const isTextGenerationModelDirty = !Equal.equals(
    settings.textGenerationModelSelection ?? null,
    DEFAULT_UNIFIED_SETTINGS.textGenerationModelSelection ?? null,
  );
  const isBackgroundActivityDirty = hasChangedBackgroundActivitySettings(settings);

  const changedSettingLabels = [
    ...(hiddenNavigationEntries.length > 0 ? [gt`Navigation entries`] : []),
    ...(theme !== "system" ? [gt`Theme`] : []),
    ...(!followSystem ? [gt`Follow system`] : []),
    ...(themeHalves !== null ? [gt`Theme mix`] : []),
    ...(settings.appearanceContrast !== DEFAULT_UNIFIED_SETTINGS.appearanceContrast
      ? [gt`Contrast`]
      : []),
    ...(settings.glassOpacity !== DEFAULT_UNIFIED_SETTINGS.glassOpacity ? [gt`Glass opacity`] : []),
    ...(settings.diffColorScheme !== DEFAULT_UNIFIED_SETTINGS.diffColorScheme
      ? [gt`Change count colors`]
      : []),
    ...(settings.chatWidth !== DEFAULT_UNIFIED_SETTINGS.chatWidth ? [gt`Chat width`] : []),
    ...(settings.effortDisplay !== DEFAULT_UNIFIED_SETTINGS.effortDisplay
      ? [gt`Effort display`]
      : []),
    ...(settings.mathRenderingEnabled !== DEFAULT_UNIFIED_SETTINGS.mathRenderingEnabled
      ? [gt`Render math`]
      : []),
    ...(settings.panelAnimationDurationMs !== DEFAULT_UNIFIED_SETTINGS.panelAnimationDurationMs
      ? [gt`Panel animations`]
      : []),
    ...(settings.environmentIdentificationMode !==
    DEFAULT_UNIFIED_SETTINGS.environmentIdentificationMode
      ? [gt`Build marker`]
      : []),
    ...(settings.language !== DEFAULT_UNIFIED_SETTINGS.language ? [gt`Language`] : []),
    ...(settings.timestampFormat !== DEFAULT_UNIFIED_SETTINGS.timestampFormat
      ? [gt`Time format`]
      : []),
    ...(settings.notificationMode !== DEFAULT_UNIFIED_SETTINGS.notificationMode
      ? [gt`Thread notifications`]
      : []),
    ...(settings.inAppNotificationsEnabled !== DEFAULT_UNIFIED_SETTINGS.inAppNotificationsEnabled
      ? [gt`In-app notifications`]
      : []),
    ...(settings.sidebarProjectGroupingMode !== DEFAULT_UNIFIED_SETTINGS.sidebarProjectGroupingMode
      ? [gt`Project grouping`]
      : []),
    ...(settings.sidebarProjectSortOrder !== DEFAULT_UNIFIED_SETTINGS.sidebarProjectSortOrder
      ? [gt`Project order`]
      : []),
    ...(settings.sidebarWorkingShelfEnabled !== DEFAULT_UNIFIED_SETTINGS.sidebarWorkingShelfEnabled
      ? [gt`Working section`]
      : []),
    ...(settings.sidebarAutoSettleAfterDays !== DEFAULT_UNIFIED_SETTINGS.sidebarAutoSettleAfterDays
      ? [gt`Auto-settle inactive threads`]
      : []),
    ...(settings.autoResumeLimitedThreads !== DEFAULT_UNIFIED_SETTINGS.autoResumeLimitedThreads
      ? [gt`Resume after usage limits`]
      : []),
    ...(settings.snoozeLimitedThreads !== DEFAULT_UNIFIED_SETTINGS.snoozeLimitedThreads
      ? [gt`Snooze until limits reset`]
      : []),
    ...(!sameSnoozePresets(settings.snoozePresets, DEFAULT_UNIFIED_SETTINGS.snoozePresets)
      ? [gt`Snooze options`]
      : []),
    ...(settings.wordWrap !== DEFAULT_UNIFIED_SETTINGS.wordWrap ? [gt`Word wrap`] : []),
    ...(settings.persistComposerContextStrip !==
    DEFAULT_UNIFIED_SETTINGS.persistComposerContextStrip
      ? [gt`Composer context`]
      : []),
    ...getChangedTypographySettingLabels(settings, messages),
    ...(!isDefaultSidebarRowLayout(resolveSidebarRowLayout(settings.sidebarRowLayout))
      ? [gt`Sidebar thread rows`]
      : []),
    ...(!isDefaultThreadDetailsVisibility(resolveThreadDetailsVisibility(settings)) ||
    !isDefaultThreadDetailsOrder(resolveThreadDetailsOrder(settings))
      ? [gt`Thread details`]
      : []),
    ...(settings.proactivePanelsEnabled !== DEFAULT_UNIFIED_SETTINGS.proactivePanelsEnabled
      ? [gt`Open the subagents panel automatically`]
      : []),
    ...(settings.showSkillsInSlashMenu !== DEFAULT_UNIFIED_SETTINGS.showSkillsInSlashMenu
      ? [gt`Show skills in slash menu`]
      : []),
    ...(settings.composerRichTextEnabled !== DEFAULT_UNIFIED_SETTINGS.composerRichTextEnabled
      ? [gt`Rich text composer`]
      : []),
    ...(settings.sendShortcut !== DEFAULT_UNIFIED_SETTINGS.sendShortcut ? [gt`Send shortcut`] : []),
    ...(settings.followUpBehavior !== DEFAULT_UNIFIED_SETTINGS.followUpBehavior
      ? [gt`Follow-up behavior`]
      : []),
    ...(settings.sideThreadOpenTarget !== DEFAULT_UNIFIED_SETTINGS.sideThreadOpenTarget
      ? [gt`Open subagents and side chats in`]
      : []),
    ...(settings.toolCallVisibility !== DEFAULT_UNIFIED_SETTINGS.toolCallVisibility
      ? [gt`Tool calls in chat`]
      : []),
    ...(settings.screenReaderAnnouncements !== DEFAULT_UNIFIED_SETTINGS.screenReaderAnnouncements
      ? [gt`Screen reader announcements`]
      : []),
    ...(settings.screenReaderWindowTitle !== DEFAULT_UNIFIED_SETTINGS.screenReaderWindowTitle
      ? [gt`Screen reader window title`]
      : []),
    ...(settings.responseStreamingMode !== DEFAULT_UNIFIED_SETTINGS.responseStreamingMode
      ? [gt`Response streaming`]
      : []),
    ...(settings.continueThreadsAfterServerUpdate !==
    DEFAULT_UNIFIED_SETTINGS.continueThreadsAfterServerUpdate
      ? [gt`Continue threads after restarts`]
      : []),
    ...(isBackgroundActivityDirty ? [gt`Background activity`] : []),
    ...(settings.keepAwakeWhileAgentsWork !== DEFAULT_UNIFIED_SETTINGS.keepAwakeWhileAgentsWork
      ? [gt`Keep awake while agents work`]
      : []),
    ...(settings.defaultThreadEnvMode !== DEFAULT_UNIFIED_SETTINGS.defaultThreadEnvMode
      ? [gt`New thread mode`]
      : []),
    ...(settings.addProjectBaseDirectory !== DEFAULT_UNIFIED_SETTINGS.addProjectBaseDirectory
      ? [gt`Add project base directory`]
      : []),
    ...(settings.confirmThreadUnpin !== DEFAULT_UNIFIED_SETTINGS.confirmThreadUnpin
      ? [gt`Unpin confirmation`]
      : []),
    ...(settings.confirmThreadArchive !== DEFAULT_UNIFIED_SETTINGS.confirmThreadArchive
      ? [gt`Archive confirmation`]
      : []),
    ...(settings.confirmTerminalClose !== DEFAULT_UNIFIED_SETTINGS.confirmTerminalClose
      ? [gt`Terminal close confirmation`]
      : []),
    ...(settings.confirmThreadDelete !== DEFAULT_UNIFIED_SETTINGS.confirmThreadDelete
      ? [gt`Delete confirmation`]
      : []),
    ...(isTextGenerationModelDirty ? [gt`Text generation model`] : []),
    ...(settings.generateThreadTitles ? [gt`Generate thread titles`] : []),
    ...(settings.thinkingTranslation !== DEFAULT_UNIFIED_SETTINGS.thinkingTranslation
      ? [gt`Thinking translation`]
      : []),
    ...(settings.threadTitleInstructions !== DEFAULT_UNIFIED_SETTINGS.threadTitleInstructions
      ? [gt`Thread title instructions`]
      : []),
  ];

  const restoreDefaults = async () => {
    if (changedSettingLabels.length === 0) return;
    const api = readLocalApi();
    const confirmed = await (api ?? ensureLocalApi()).dialogs.confirm(
      [
        gt`Restore default settings?`,
        gt`This will reset: ${{ settings: changedSettingLabels.join(", ") }}.`,
      ].join("\n"),
      {
        variant: "destructive",
        confirmLabel: gt({ context: "verb, restores the default settings" })`Restore`,
      },
    );
    if (!confirmed) return;

    // Reset only dirty theme keys so storage failures cannot block other settings; re-read after confirmation
    // for safe rollback.
    let previousTheme = theme;
    try {
      previousTheme = readThemePreference();
    } catch {}
    const liveHalves = readThemeHalves();
    const needsThemeReset = previousTheme !== "system";
    const needsMixReset = liveHalves !== null;
    const needsFollowSystemReset = readAppearanceModePreference(previousTheme) !== "system";
    const notifyThemeRestoreFailure = () => {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Couldn't restore theme settings`,
          description: gt`Try again.`,
        }),
      );
    };
    // Restore the base preference before the mix because restoring the base clears the mix.
    const previousHalves = liveHalves;
    const rollbackThemeState = () => {
      if (needsThemeReset) setTheme(previousTheme);
      if (previousHalves?.light) setThemeHalf("light", previousHalves.light);
      if (previousHalves?.dark) setThemeHalf("dark", previousHalves.dark);
    };
    if (needsThemeReset && !setTheme("system")) {
      notifyThemeRestoreFailure();
      return;
    }
    if (needsMixReset && !clearThemeHalves()) {
      rollbackThemeState();
      notifyThemeRestoreFailure();
      return;
    }
    if (needsFollowSystemReset && !setFollowSystem(true)) {
      rollbackThemeState();
      notifyThemeRestoreFailure();
      return;
    }
    updateSettings({
      appearanceContrast: DEFAULT_UNIFIED_SETTINGS.appearanceContrast,
      diffColorScheme: DEFAULT_UNIFIED_SETTINGS.diffColorScheme,
      chatWidth: DEFAULT_UNIFIED_SETTINGS.chatWidth,
      effortDisplay: DEFAULT_UNIFIED_SETTINGS.effortDisplay,
      mathRenderingEnabled: DEFAULT_UNIFIED_SETTINGS.mathRenderingEnabled,
      language: DEFAULT_UNIFIED_SETTINGS.language,
      timestampFormat: DEFAULT_UNIFIED_SETTINGS.timestampFormat,
      notificationMode: DEFAULT_UNIFIED_SETTINGS.notificationMode,
      inAppNotificationsEnabled: DEFAULT_UNIFIED_SETTINGS.inAppNotificationsEnabled,
      wordWrap: DEFAULT_UNIFIED_SETTINGS.wordWrap,
      persistComposerContextStrip: DEFAULT_UNIFIED_SETTINGS.persistComposerContextStrip,
      proactivePanelsEnabled: DEFAULT_UNIFIED_SETTINGS.proactivePanelsEnabled,
      showSkillsInSlashMenu: DEFAULT_UNIFIED_SETTINGS.showSkillsInSlashMenu,
      composerRichTextEnabled: DEFAULT_UNIFIED_SETTINGS.composerRichTextEnabled,
      sendShortcut: DEFAULT_UNIFIED_SETTINGS.sendShortcut,
      followUpBehavior: DEFAULT_UNIFIED_SETTINGS.followUpBehavior,
      sideThreadOpenTarget: DEFAULT_UNIFIED_SETTINGS.sideThreadOpenTarget,
      toolCallVisibility: DEFAULT_UNIFIED_SETTINGS.toolCallVisibility,
      screenReaderAnnouncements: DEFAULT_UNIFIED_SETTINGS.screenReaderAnnouncements,
      screenReaderWindowTitle: DEFAULT_UNIFIED_SETTINGS.screenReaderWindowTitle,
      environmentIdentificationMode: DEFAULT_UNIFIED_SETTINGS.environmentIdentificationMode,
      glassOpacity: DEFAULT_UNIFIED_SETTINGS.glassOpacity,
      panelAnimationDurationMs: DEFAULT_UNIFIED_SETTINGS.panelAnimationDurationMs,
      sidebarProjectGroupingMode: DEFAULT_UNIFIED_SETTINGS.sidebarProjectGroupingMode,
      sidebarProjectSortOrder: DEFAULT_UNIFIED_SETTINGS.sidebarProjectSortOrder,
      sidebarWorkingShelfEnabled: DEFAULT_UNIFIED_SETTINGS.sidebarWorkingShelfEnabled,
      sidebarAutoSettleAfterDays: DEFAULT_UNIFIED_SETTINGS.sidebarAutoSettleAfterDays,
      autoResumeLimitedThreads: DEFAULT_UNIFIED_SETTINGS.autoResumeLimitedThreads,
      snoozeLimitedThreads: DEFAULT_UNIFIED_SETTINGS.snoozeLimitedThreads,
      snoozePresets: DEFAULT_UNIFIED_SETTINGS.snoozePresets,
      responseStreamingMode: DEFAULT_UNIFIED_SETTINGS.responseStreamingMode,
      continueThreadsAfterServerUpdate: DEFAULT_UNIFIED_SETTINGS.continueThreadsAfterServerUpdate,
      backgroundActivity: DEFAULT_UNIFIED_SETTINGS.backgroundActivity,
      keepAwakeWhileAgentsWork: DEFAULT_UNIFIED_SETTINGS.keepAwakeWhileAgentsWork,
      backgroundActivityProfile: DEFAULT_UNIFIED_SETTINGS.backgroundActivityProfile,
      defaultThreadEnvMode: DEFAULT_UNIFIED_SETTINGS.defaultThreadEnvMode,
      addProjectBaseDirectory: DEFAULT_UNIFIED_SETTINGS.addProjectBaseDirectory,
      confirmThreadArchive: DEFAULT_UNIFIED_SETTINGS.confirmThreadArchive,
      confirmTerminalClose: DEFAULT_UNIFIED_SETTINGS.confirmTerminalClose,
      confirmThreadDelete: DEFAULT_UNIFIED_SETTINGS.confirmThreadDelete,
      confirmThreadUnpin: DEFAULT_UNIFIED_SETTINGS.confirmThreadUnpin,
      textGenerationModelSelection: DEFAULT_UNIFIED_SETTINGS.textGenerationModelSelection,
      generateThreadTitles: DEFAULT_UNIFIED_SETTINGS.generateThreadTitles,
      threadTitleInstructions: DEFAULT_UNIFIED_SETTINGS.threadTitleInstructions,
      thinkingTranslation: DEFAULT_UNIFIED_SETTINGS.thinkingTranslation,
      sidebarRowLayout: DEFAULT_UNIFIED_SETTINGS.sidebarRowLayout,
      ...RESET_THREAD_DETAILS_ITEMS,
      fontFamilySans: DEFAULT_UNIFIED_SETTINGS.fontFamilySans,
      fontFamilyComposer: DEFAULT_UNIFIED_SETTINGS.fontFamilyComposer,
      fontFamilyCode: DEFAULT_UNIFIED_SETTINGS.fontFamilyCode,
      fontFamilyTerminal: DEFAULT_UNIFIED_SETTINGS.fontFamilyTerminal,
      fontSizeInterface: DEFAULT_UNIFIED_SETTINGS.fontSizeInterface,
      fontSizePrompt: DEFAULT_UNIFIED_SETTINGS.fontSizePrompt,
      fontSizeCode: DEFAULT_UNIFIED_SETTINGS.fontSizeCode,
      fontSizeTerminal: DEFAULT_UNIFIED_SETTINGS.fontSizeTerminal,
      fontSmoothing: DEFAULT_UNIFIED_SETTINGS.fontSmoothing,
    });
    setHiddenNavigationEntries([]);
    onRestored?.();
  };

  return {
    changedSettingLabels,
    restoreDefaults,
  };
}

const AUTO_SETTLE_DEFAULT_DAYS = DEFAULT_UNIFIED_SETTINGS.sidebarAutoSettleAfterDays ?? 7;

function AutoSettleDaysInput({
  value,
  onCommit,
}: {
  value: number;
  onCommit: (days: number, options: { onFailed: () => void }) => void;
}) {
  const gt = useGT();
  const [stored, setField] = useState(() => autoSettleDaysField(value));
  const field = syncAutoSettleDaysField(stored, value);
  if (field !== stored) setField(field);

  const commit = () => {
    const next = commitAutoSettleDaysField(field);
    setField(next.field);
    if (next.submit === null) return;
    const { revision } = next.field;
    onCommit(next.submit, {
      onFailed: () => setField((current) => failAutoSettleDaysField(current, revision)),
    });
  };

  return (
    <Input
      size="sm"
      type="number"
      min={MIN_SIDEBAR_AUTO_SETTLE_AFTER_DAYS}
      max={MAX_SIDEBAR_AUTO_SETTLE_AFTER_DAYS}
      className="w-20"
      value={field.draft}
      onChange={(event) => setField(editAutoSettleDaysField(field, event.target.value))}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) {
          // Base UI's Escape dismiss skips isComposing, not a bare keyCode 229 from an IME.
          if (event.key === "Escape") event.stopPropagation();
          return;
        }
        if (event.key === "Enter") commit();
        if (event.key === "Escape" && field.dirty) {
          // An unhandled Escape closes the settings page, and the blur that follows would save.
          event.preventDefault();
          event.stopPropagation();
          setField(cancelAutoSettleDaysField(field));
        }
      }}
      aria-label={gt`Days of inactivity before auto-settle`}
    />
  );
}

function RestoreDeviceDefaultsSection({ onRestored }: { readonly onRestored: () => void }) {
  const gt = useGT();
  const { changedSettingLabels, restoreDefaults } = useSettingsRestore(onRestored);
  if (changedSettingLabels.length === 0) return null;
  return (
    <SettingsSection title={gt`Reset`} hideTitle>
      <SettingsRow
        title={gt`Restore device defaults`}
        description={gt`Changed on this device: ${{ settings: changedSettingLabels.join(", ") }}.`}
        control={
          <Button size="sm" variant="outline" onClick={() => void restoreDefaults()}>
            <T context="button, opens a confirmation">Restore…</T>
          </Button>
        }
      />
    </SettingsSection>
  );
}

const LANGUAGE_OPTIONS = [SYSTEM_LANGUAGE, ...SUPPORTED_LOCALES];
const TIMESTAMP_FORMATS = ["locale", "12-hour", "24-hour"] as const;

export function GeneralSettingsPanel() {
  const gt = useGT();
  const m = useMessages();
  const setting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const reset = useSettingReset();
  // Text fields hold drafts, so a restore starts the rows over.
  const [restoreCount, setRestoreCount] = useState(0);
  const lastEnabledProjectGroupingMode = useRef<SidebarProjectGroupingMode>(
    readLastEnabledProjectGroupingMode(),
  );
  const languageValue = SUPPORTED_LOCALES.includes(settings.language)
    ? settings.language
    : SYSTEM_LANGUAGE;

  return (
    <SettingsPageContainer key={restoreCount}>
      <SettingsSection id="display" title={gt`Language and time`}>
        <SettingsRow
          {...setting("language")}
          resetAction={reset("language", gt`Reset language to default`)}
          control={
            <SettingsSelect
              label={gt`Language`}
              value={languageValue}
              options={LANGUAGE_OPTIONS.map((value) => ({
                value,
                label:
                  value === SYSTEM_LANGUAGE
                    ? m(TIMESTAMP_FORMAT_LABELS.locale)
                    : nativeLanguageName(value),
              }))}
              onChange={(language) => updateSettings({ language })}
            />
          }
        />
        <SettingsRow
          {...setting("time-format")}
          resetAction={reset("timestampFormat", gt`Reset time format to default`)}
          control={
            <SettingsSelect
              label={gt`Timestamp format`}
              value={settings.timestampFormat}
              options={TIMESTAMP_FORMATS.map((value) => ({
                value,
                label: m(TIMESTAMP_FORMAT_LABELS[value]),
              }))}
              onChange={(timestampFormat) => updateSettings({ timestampFormat })}
            />
          }
        />
      </SettingsSection>

      <SettingsSection id="notifications" title={gt`Notifications`}>
        <NotificationSettings />
        <SettingsRow
          {...setting("in-app-notifications")}
          description={gt`A message in the corner when another thread finishes, fails or needs you.`}
          control={
            <Switch
              checked={settings.inAppNotificationsEnabled}
              onCheckedChange={(checked) => updateSettings({ inAppNotificationsEnabled: checked })}
              aria-label={gt`In-app notifications`}
            />
          }
        />
      </SettingsSection>

      <SettingsSection id="sidebar" title={gt`Sidebar`}>
        <SidebarNavigationSettings />
        <SettingsRow
          {...setting("working-shelf")}
          description={gt`Keeps threads that are working in a section of their own until they need you.`}
          resetAction={reset("sidebarWorkingShelfEnabled", gt`Reset working section to default`)}
          control={
            <Switch
              checked={settings.sidebarWorkingShelfEnabled}
              onCheckedChange={(checked) =>
                updateSettings({ sidebarWorkingShelfEnabled: Boolean(checked) })
              }
              aria-label={gt`Working section`}
            />
          }
        />
        <SettingsRow
          {...setting("project-grouping")}
          description={gt`Shows the same repository on several workstations as one project.`}
          resetAction={reset("sidebarProjectGroupingMode", gt`Reset project grouping to default`)}
          control={
            <Switch
              checked={isProjectGroupingEnabled(settings.sidebarProjectGroupingMode)}
              onCheckedChange={(checked) => {
                if (!checked && settings.sidebarProjectGroupingMode !== "separate") {
                  lastEnabledProjectGroupingMode.current = settings.sidebarProjectGroupingMode;
                  rememberEnabledProjectGroupingMode(settings.sidebarProjectGroupingMode);
                }
                updateSettings({
                  sidebarProjectGroupingMode: projectGroupingModeFromToggle(
                    checked,
                    lastEnabledProjectGroupingMode.current,
                  ),
                });
              }}
              aria-label={gt`Project grouping`}
            />
          }
        />
        <SettingsRow
          {...setting("project-order")}
          description={gt`In project pickers and the command palette.`}
          resetAction={reset("sidebarProjectSortOrder", gt`Reset project order to default`)}
          control={
            <SettingsSelect
              label={gt`Project order`}
              value={settings.sidebarProjectSortOrder}
              options={SidebarProjectSortOrder.literals.map((value) => ({
                value,
                label: m(SIDEBAR_PROJECT_SORT_ORDER_LABELS[value]),
              }))}
              onChange={(sidebarProjectSortOrder) => updateSettings({ sidebarProjectSortOrder })}
            />
          }
        />
      </SettingsSection>

      <SettingsSection id="confirmations" title={gt`Confirmations`}>
        <SettingsRow
          {...setting("unpin-confirmation")}
          resetAction={reset("confirmThreadUnpin", gt`Reset unpin confirmation to default`)}
          control={
            <Switch
              checked={settings.confirmThreadUnpin}
              onCheckedChange={(checked) =>
                updateSettings({ confirmThreadUnpin: Boolean(checked) })
              }
              aria-label={gt`Confirm thread unpinning`}
            />
          }
        />
        <SettingsRow
          {...setting("archive-confirmation")}
          resetAction={reset("confirmThreadArchive", gt`Reset archive confirmation to default`)}
          control={
            <Switch
              checked={settings.confirmThreadArchive}
              onCheckedChange={(checked) =>
                updateSettings({ confirmThreadArchive: Boolean(checked) })
              }
              aria-label={gt`Confirm thread archiving`}
            />
          }
        />
        <SettingsRow
          {...setting("delete-confirmation")}
          resetAction={reset("confirmThreadDelete", gt`Reset delete confirmation to default`)}
          control={
            <Switch
              checked={settings.confirmThreadDelete}
              onCheckedChange={(checked) =>
                updateSettings({ confirmThreadDelete: Boolean(checked) })
              }
              aria-label={gt`Confirm thread deletion`}
            />
          }
        />
        <SettingsRow
          {...setting("terminal-close-confirmation")}
          resetAction={reset(
            "confirmTerminalClose",
            gt`Reset terminal close confirmation to default`,
          )}
          control={
            <Switch
              checked={settings.confirmTerminalClose}
              onCheckedChange={(checked) =>
                updateSettings({ confirmTerminalClose: Boolean(checked) })
              }
              aria-label={gt`Confirm terminal closing`}
            />
          }
        />
      </SettingsSection>

      <BrowserSettings />
      <RestoreDeviceDefaultsSection onRestored={() => setRestoreCount((count) => count + 1)} />
    </SettingsPageContainer>
  );
}

export function ChatSettingsPanel() {
  const setting = useSearchableSetting();
  const gt = useGT();
  const modifierLabel = isMacPlatform(navigator.platform) ? "⌘" : "Ctrl";
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const reset = useSettingReset();

  return (
    <SettingsPageContainer
      searchTargetFallbacks={{
        "follow-ups": "follow-up-behavior",
        "side-threads": "side-thread-open-target",
      }}
    >
      <SettingsSection id="composer" title={gt`Composer`}>
        <SettingsRow
          {...setting("send-shortcut")}
          description={
            settings.sendShortcut === "mod-enter-multiline"
              ? gt`Enter sends a prompt of one line. With several lines, Enter starts a new line and ${{ modifier: modifierLabel }} + Enter sends.`
              : settings.sendShortcut === "mod-enter"
                ? gt`Enter starts a new line.`
                : gt`Shift + Enter starts a new line.`
          }
          resetAction={reset("sendShortcut", gt`Reset send shortcut to default`)}
          control={
            <SettingsSelect
              label={gt`Send shortcut`}
              value={settings.sendShortcut}
              options={[
                { value: "enter", label: "Enter" },
                {
                  value: "mod-enter-multiline",
                  label: gt`${{ modifierLabel }} + Enter for several lines`,
                },
                { value: "mod-enter", label: gt`${{ modifierLabel }} + Enter always` },
              ]}
              onChange={(sendShortcut) => updateSettings({ sendShortcut })}
            />
          }
        />
        <SettingsRow
          {...setting("follow-up-behavior")}
          description={
            settings.sendShortcut === "mod-enter-multiline"
              ? gt`While the agent works, queue your next message or steer the current turn. To do the opposite for one message, press ${{ modifier: modifierLabel }} + Enter for a single line or ${{ modifier: modifierLabel }} + Shift + Enter for several.`
              : settings.sendShortcut === "mod-enter"
                ? gt`While the agent works, queue your next message or steer the current turn. Press ${{ modifier: modifierLabel }} + Shift + Enter to do the opposite for one message.`
                : gt`While the agent works, queue your next message or steer the current turn. Press ${{ modifier: modifierLabel }} + Enter to do the opposite for one message.`
          }
          resetAction={reset("followUpBehavior", gt`Reset follow-up behavior to default`)}
          control={
            <SettingsSelect
              label={gt`Follow-up behavior`}
              value={settings.followUpBehavior}
              options={[
                { value: "queue", label: gt`Queue` },
                { value: "steer", label: gt`Steer` },
              ]}
              onChange={(followUpBehavior) => updateSettings({ followUpBehavior })}
            />
          }
        />
        <SettingsRow
          {...setting("composer-rich-text")}
          description={gt`Show formatted Markdown as you type.`}
          resetAction={reset("composerRichTextEnabled", gt`Reset rich text composer to default`)}
          control={
            <Switch
              checked={settings.composerRichTextEnabled}
              onCheckedChange={(checked) =>
                updateSettings({ composerRichTextEnabled: Boolean(checked) })
              }
              aria-label={gt`Rich text composer`}
            />
          }
        />
        <SettingsRow
          {...setting("skills-in-slash-menu")}
          description={gt`Skills are always listed when you type $.`}
          resetAction={reset("showSkillsInSlashMenu", gt`Reset skills in slash menu to default`)}
          control={
            <Switch
              checked={settings.showSkillsInSlashMenu}
              onCheckedChange={(checked) =>
                updateSettings({ showSkillsInSlashMenu: Boolean(checked) })
              }
              aria-label={gt`Show skills in slash menu`}
            />
          }
        />
      </SettingsSection>

      <SettingsSection id="activity" title={gt`Conversation`}>
        <ToolCallVisibilityRow />
        <SettingsRow
          {...setting("side-thread-open-target")}
          description={
            settings.sideThreadOpenTarget === "panel"
              ? gt`${{ modifier: modifierLabel }}-click or middle-click opens it in the main view.`
              : gt`${{ modifier: modifierLabel }}-click or middle-click opens it in the right panel.`
          }
          resetAction={reset(
            "sideThreadOpenTarget",
            gt`Reset where subagents and side chats open to default`,
          )}
          control={
            <SettingsSelect
              label={gt`Open subagents and side chats in`}
              value={settings.sideThreadOpenTarget}
              options={[
                { value: "panel", label: gt`Right panel` },
                { value: "main", label: gt`Main view` },
              ]}
              onChange={(sideThreadOpenTarget) => updateSettings({ sideThreadOpenTarget })}
            />
          }
        />
      </SettingsSection>

      <SettingsSection id="screen-reader" title={gt`Screen reader`}>
        <ScreenReaderAnnouncementsRow />
        <ScreenReaderWindowTitleRow />
      </SettingsSection>
    </SettingsPageContainer>
  );
}

const TOOL_CALL_VISIBILITY_LABELS: Record<ToolCallVisibility, string | Msg> = {
  showAll: msg("Show all"),
  hideSuccessful: msg("Hide successful"),
  hideAll: msg("Hide all"),
  zen: msg({ context: "tool call visibility" })`Zen`,
};

const TOOL_CALL_VISIBILITY_DESCRIPTIONS: Record<ToolCallVisibility, string> = {
  showAll: msg("Every command, edit and search the agent runs."),
  hideSuccessful: msg("Only tool calls that failed."),
  hideAll: msg("Approvals, questions and errors always show."),
  zen: msg("Only final answers. Approvals, questions and errors always show."),
};

function ToolCallVisibilityRow() {
  const messages = useMessages();
  const setting = useSearchableSetting();
  const gt = useGT();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const reset = useSettingReset();
  return (
    <SettingsRow
      {...setting("tool-call-visibility")}
      description={messages(TOOL_CALL_VISIBILITY_DESCRIPTIONS[settings.toolCallVisibility])}
      resetAction={reset("toolCallVisibility", gt`Reset tool calls in chat to default`)}
      control={
        <SettingsSelect
          label={gt`Tool calls in chat`}
          value={settings.toolCallVisibility}
          options={ToolCallVisibility.literals.map((value) => ({
            value,
            label: messages(TOOL_CALL_VISIBILITY_LABELS[value]),
          }))}
          onChange={(toolCallVisibility) => updateSettings({ toolCallVisibility })}
        />
      }
    />
  );
}

const SCREEN_READER_ANNOUNCEMENTS_LABELS: Record<ScreenReaderAnnouncements, string> = {
  status: msg("Status only"),
  messages: msg("Status and messages"),
  everything: msg("Everything"),
};

const SCREEN_READER_ANNOUNCEMENTS_DESCRIPTIONS: Record<ScreenReaderAnnouncements, string> = {
  status: msg("Says when a turn starts, needs you and ends."),
  messages: msg("Also reads what the agent writes before its last message."),
  everything: msg("Also reads each step the agent takes."),
};

function ScreenReaderAnnouncementsRow() {
  const messages = useMessages();
  const setting = useSearchableSetting();
  const gt = useGT();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const reset = useSettingReset();
  return (
    <SettingsRow
      {...setting("screen-reader-announcements")}
      description={messages(
        SCREEN_READER_ANNOUNCEMENTS_DESCRIPTIONS[settings.screenReaderAnnouncements],
      )}
      resetAction={reset(
        "screenReaderAnnouncements",
        gt`Reset screen reader announcements to default`,
      )}
      control={
        <SettingsSelect
          label={gt`Screen reader announcements`}
          value={settings.screenReaderAnnouncements}
          options={ScreenReaderAnnouncements.literals.map((value) => ({
            value,
            label: messages(SCREEN_READER_ANNOUNCEMENTS_LABELS[value]),
          }))}
          onChange={(screenReaderAnnouncements) => updateSettings({ screenReaderAnnouncements })}
        />
      }
    />
  );
}

function ScreenReaderWindowTitleRow() {
  const setting = useSearchableSetting();
  const gt = useGT();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const reset = useSettingReset();
  return (
    <SettingsRow
      {...setting("screen-reader-window-title")}
      description={gt`Starts the window title with the thread's status and name. Taskbars, shared screens and time trackers see it too.`}
      resetAction={reset(
        "screenReaderWindowTitle",
        gt`Reset screen reader window title to default`,
      )}
      control={
        <Switch
          checked={settings.screenReaderWindowTitle}
          onCheckedChange={(checked) => updateSettings({ screenReaderWindowTitle: checked })}
          aria-label={gt`Screen reader window title`}
        />
      }
    />
  );
}

/** The Providers panel can render without a settings scope, as its tests do; this row needs one. */
export function CompactIdleThreadsRow() {
  return useOptionalSettingsScope() === null ? null : <ScopedCompactIdleThreadsRow />;
}

const IDLE_COMPACTION_MODE_LABELS: Record<IdleCompactionMode, string | Msg> = {
  onReturn: msg("When you return"),
  beforeCacheExpires: msg("Before the cache expires (beta)"),
  off: msg({ context: "idle thread compaction mode" })`Never`,
};

function ScopedCompactIdleThreadsRow() {
  const setting = useSearchableSetting();
  const gt = useGT();
  const messages = useMessages();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const { targets } = useSettingsScope();
  const idleCompaction = scopedIdleCompaction(targets.length > 0 ? targets : [{ settings }]);

  return (
    <SettingsRow
      serverScoped
      settingKeys={["idleCompaction", "compactIdleThreads"]}
      mixed={idleCompaction.mixed}
      {...setting("compact-idle-threads")}
      description={gt`For Claude threads over 200,000 tokens. Each Claude provider can override this.`}
      resetAction={
        globalIdleCompaction(settings) !== globalIdleCompaction(DEFAULT_UNIFIED_SETTINGS) ? (
          <SettingResetButton
            ariaLabel={gt`Reset compact idle threads to default`}
            onClick={() =>
              updateSettings({ idleCompaction: globalIdleCompaction(DEFAULT_UNIFIED_SETTINGS) })
            }
          />
        ) : null
      }
      control={
        <SettingsSelect
          label={gt`Compact idle threads`}
          value={idleCompaction.mixed ? null : globalIdleCompaction(settings)}
          options={IDLE_COMPACTION_MODES.map(({ value }) => ({
            value,
            label: messages(IDLE_COMPACTION_MODE_LABELS[value]),
            // A server from before modes has only the on/off switch, so it cannot store "Never".
            disabled: value === "off" && !idleCompaction.neverAvailable,
          }))}
          onChange={(mode) => updateSettings({ idleCompaction: mode })}
        />
      }
    />
  );
}

export function ThreadsSettingsPanel() {
  const setting = useSearchableSetting();
  const messages = useMessages();
  const gt = useGT();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const navigate = useNavigate();
  const { environment, connectedEnvironments, target, scope } = useSettingsScope();
  const isProjectScope = scope.kind === "project" || scope.kind === "checkout";
  const environmentId = environment?.environmentId ?? null;
  const hasServerTargets = connectedEnvironments.length > 0;
  const mixedResponseStreamingMode = useScopedSettingsMixed(["responseStreamingMode"]);
  const providersByEnvironment = useEnvironmentProviders();
  const serverProviders =
    (environment?.serverConfig
      ? providersByEnvironment.get(environment.environmentId)
      : undefined) ?? EMPTY_SERVER_PROVIDERS;

  const textGenerationTargets = useTextGenerationTargets({
    environmentId,
    settings,
    providers: serverProviders.filter((provider) => provider.supportsTextGeneration !== false),
    projectId: target?.projectId ?? null,
    selections: [settings.textGenerationModelSelection],
  });
  const textGenerationProviders = textGenerationTargets.providers;
  const textGenerationModelSelection = resolveAppModelSelectionState(
    settings,
    textGenerationProviders,
    textGenerationTargets.entries,
  );
  const textGenInstanceId = textGenerationModelSelection.instanceId;
  const textGenModel = textGenerationModelSelection.model;
  const textGenModelOptions = textGenerationModelSelection.options;
  const textGenerationModelInstanceEntries = textGenerationTargets.entries;
  const hasTextGenerationProvider = textGenerationModelInstanceEntries.some(
    (entry) => entry.enabled && entry.isAvailable,
  );
  const textGenInstanceEntry = textGenerationModelInstanceEntries.find(
    (entry) => entry.instanceId === textGenInstanceId,
  );
  const textGenProvider: ProviderDriverKind =
    textGenInstanceEntry?.driverKind ?? DEFAULT_DRIVER_KIND;
  const textGenerationModelOptionsByInstance = getTextGenerationModelOptionsByInstance(
    settings,
    textGenerationProviders,
    textGenInstanceId,
    textGenModel,
  );
  const isTextGenerationModelDirty = !Equal.equals(
    settings.textGenerationModelSelection ?? null,
    DEFAULT_UNIFIED_SETTINGS.textGenerationModelSelection ?? null,
  );
  const textGenerationModelDisabledReason = useScopedModelDisabledReason(
    settings,
    textGenerationModelInstanceEntries,
    true,
  );
  const reset = useSettingReset();
  const mixedTextGenerationModel = useScopedSettingsMixed(["textGenerationModelSelection"]);

  return (
    <SettingsPageContainer>
      <ProjectDefaultsSettings category="general" />

      <SettingsSection id="text-generation" title={gt`Text generation`}>
        <SettingsRow
          serverScoped
          settingKeys={["generateThreadTitles"]}
          {...setting("generate-thread-titles")}
          description={gt`When off, the first message becomes the title.`}
          control={
            <ScopedSwitch
              settingKeys={["generateThreadTitles"]}
              checked={settings.generateThreadTitles}
              disabled={!hasServerTargets}
              onCheckedChange={(checked) => updateSettings({ generateThreadTitles: checked })}
              aria-label={gt`Generate thread titles`}
            />
          }
        />
        <SettingsRow
          serverScoped
          settingKeys={["textGenerationModelSelection"]}
          {...setting("text-generation-model")}
          description={gt`For thread titles and thinking translation. Text generators from Providers also appear here.`}
          resetAction={
            hasServerTargets && isTextGenerationModelDirty ? (
              <SettingResetButton
                ariaLabel={gt`Reset text generation model to default`}
                onClick={() =>
                  updateSettings({
                    textGenerationModelSelection:
                      DEFAULT_UNIFIED_SETTINGS.textGenerationModelSelection,
                  })
                }
              />
            ) : null
          }
          control={
            !hasServerTargets ? (
              <span className="text-xs text-muted-foreground">
                <T>Connect a workstation to choose a model.</T>
              </span>
            ) : !hasTextGenerationProvider ? (
              <span className="text-xs text-muted-foreground">
                <T>No provider can generate text.</T>
              </span>
            ) : (
              <div className="flex flex-wrap items-center justify-end gap-1.5">
                <ProviderModelPicker
                  environmentId={environmentId}
                  activeInstanceId={textGenInstanceId}
                  model={textGenModel}
                  lockedProvider={null}
                  instanceEntries={textGenerationModelInstanceEntries}
                  modelOptionsByInstance={textGenerationModelOptionsByInstance}
                  triggerClassName={SETTINGS_PICKER_TRIGGER_CLASSNAME}
                  {...(mixedTextGenerationModel ? { triggerLabel: gt`Mixed` } : {})}
                  getModelDisabledReason={textGenerationModelDisabledReason}
                  {...(environmentId
                    ? {
                        onOpenProviderSetup: (instanceId: ProviderInstanceId) => {
                          void navigate({
                            to: "/settings/providers",
                            search: { environmentId, instanceId },
                          });
                        },
                      }
                    : {})}
                  onInstanceModelChange={(instanceId, model) => {
                    const reason = textGenerationModelDisabledReason(instanceId, model);
                    if (reason) {
                      toastManager.add({
                        type: "error",
                        title: gt`Text generation model not saved`,
                        description: reason,
                      });
                      return;
                    }
                    updateSettings({
                      textGenerationModelSelection: resolveAppModelSelectionState(
                        {
                          ...settings,
                          textGenerationModelSelection: pickModelSelection(
                            textGenerationModelSelection,
                            instanceId,
                            model,
                          ),
                        },
                        textGenerationProviders,
                        textGenerationTargets.entries,
                      ),
                    });
                  }}
                />
                {textGenInstanceEntry ? (
                  <TraitsPicker
                    provider={textGenProvider}
                    models={textGenInstanceEntry?.models ?? []}
                    model={textGenModel}
                    modelOptions={textGenModelOptions}
                    allowPromptInjectedEffort={false}
                    includePlanAgent={selectsPlanAgent(textGenModelOptions)}
                    triggerClassName={SETTINGS_PICKER_TRIGGER_CLASSNAME}
                    onModelOptionsChange={(nextOptions) => {
                      updateSettings({
                        textGenerationModelSelection: resolveAppModelSelectionState(
                          {
                            ...settings,
                            textGenerationModelSelection: createModelSelection(
                              textGenInstanceId,
                              textGenModel,
                              nextOptions,
                            ),
                          },
                          textGenerationProviders,
                          textGenerationTargets.entries,
                        ),
                      });
                    }}
                  />
                ) : null}
              </div>
            )
          }
        />
        {!isProjectScope && hasServerTargets ? <ThinkingTranslationSettings /> : null}
        <SettingsFold
          targetIds={[setting("thread-title-instructions").id, setting("response-streaming").id]}
        >
          <ThreadTitleInstructionsSettings />
          <SettingsRow
            serverScoped
            settingKeys={["responseStreamingMode"]}
            {...setting("response-streaming")}
            description={
              mixedResponseStreamingMode
                ? gt`The selected workstations and projects use different modes.`
                : messages(RESPONSE_STREAMING_MODE_DESCRIPTIONS[settings.responseStreamingMode])
            }
            resetAction={reset("responseStreamingMode", gt`Reset response streaming to default`)}
            control={
              <SettingsSelect
                label={gt`Response streaming`}
                value={mixedResponseStreamingMode ? null : settings.responseStreamingMode}
                options={(["turn", "paragraph"] as const).map((value) => ({
                  value,
                  label: messages(RESPONSE_STREAMING_MODE_LABELS[value]),
                }))}
                onChange={(responseStreamingMode) => updateSettings({ responseStreamingMode })}
              />
            }
          />
        </SettingsFold>
      </SettingsSection>

      {hasServerTargets ? (
        <SettingsSection id="auto-settle" title={gt`Auto-settle`}>
          <SettingsRow
            serverScoped
            settingKeys={["sidebarAutoSettleAfterDays"]}
            {...setting("auto-settle-inactive-threads")}
            description={gt`Moves threads without activity to Settled. New activity brings a thread back.`}
            resetAction={reset("sidebarAutoSettleAfterDays", gt`Reset auto-settle to default`)}
            control={
              <ScopedSwitch
                settingKeys={["sidebarAutoSettleAfterDays"]}
                checked={settings.sidebarAutoSettleAfterDays !== null}
                onCheckedChange={(checked) =>
                  updateSettings({
                    sidebarAutoSettleAfterDays: checked ? AUTO_SETTLE_DEFAULT_DAYS : null,
                  })
                }
                aria-label={gt`Auto-settle inactive threads`}
              />
            }
          />
          {settings.sidebarAutoSettleAfterDays !== null ? (
            <SettingsRow
              serverScoped
              settingKeys={["sidebarAutoSettleAfterDays"]}
              title={setting("days-before-auto-settle").title}
              control={
                <AutoSettleDaysInput
                  value={settings.sidebarAutoSettleAfterDays}
                  onCommit={(days, options) =>
                    updateSettings({ sidebarAutoSettleAfterDays: days }, options)
                  }
                />
              }
            />
          ) : null}
        </SettingsSection>
      ) : null}

      {!isProjectScope ? (
        <SettingsSection id="snooze" title={gt`Snooze`}>
          <SnoozePresetsRow />
        </SettingsSection>
      ) : null}

      <SettingsSection id="usage-limits" title={gt`Usage limits`}>
        <SettingsRow
          serverScoped
          {...setting("auto-resume-limited-threads")}
          description={gt`The agent continues when the limit resets. You can cancel this in each thread.`}
          settingKeys={["autoResumeLimitedThreads"]}
          control={
            <ScopedSwitch
              settingKeys={["autoResumeLimitedThreads"]}
              checked={settings.autoResumeLimitedThreads}
              onCheckedChange={(checked) =>
                updateSettings({ autoResumeLimitedThreads: Boolean(checked) })
              }
              aria-label={gt`Resume after usage limits`}
            />
          }
        />
        <SettingsRow
          serverScoped
          {...setting("snooze-limited-threads")}
          description={gt`Moves a thread that hit its limit to Snoozed until the reset.`}
          settingKeys={["snoozeLimitedThreads"]}
          control={
            <ScopedSwitch
              settingKeys={["snoozeLimitedThreads"]}
              checked={settings.snoozeLimitedThreads}
              onCheckedChange={(checked) =>
                updateSettings({ snoozeLimitedThreads: Boolean(checked) })
              }
              aria-label={gt`Snooze until limits reset`}
            />
          }
        />
      </SettingsSection>
    </SettingsPageContainer>
  );
}

export function MaintenanceSettingsPanel() {
  const setting = useSearchableSetting();
  const gt = useGT();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const { environment, connectedEnvironments } = useSettingsScope();
  const environmentId = environment?.environmentId ?? null;
  const hasServerTargets = connectedEnvironments.length > 0;
  const reset = useSettingReset();

  return (
    <SettingsPageContainer>
      <SettingsSection id="server" title={gt`Server`} hideTitle>
        <SettingsRow
          {...setting("diagnostics")}
          description={gt`Processes, resource use, recent failures and logs.`}
          control={
            <Button
              render={
                <Link to="/settings/diagnostics" search={{ machine: environmentId ?? undefined }} />
              }
              size="sm"
              variant="outline"
            >
              <T>View diagnostics</T>
            </Button>
          }
        />
        <SettingsRow
          {...setting("continue-threads-after-server-update")}
          serverScoped
          settingKeys={["continueThreadsAfterServerUpdate"]}
          description={gt`Resumes interrupted threads when z3code starts again.`}
          resetAction={
            hasServerTargets
              ? reset(
                  "continueThreadsAfterServerUpdate",
                  gt`Reset continue threads after restarts to default`,
                )
              : null
          }
          control={
            <ScopedSwitch
              settingKeys={["continueThreadsAfterServerUpdate"]}
              checked={settings.continueThreadsAfterServerUpdate}
              disabled={!hasServerTargets}
              onCheckedChange={(checked) =>
                updateSettings({ continueThreadsAfterServerUpdate: Boolean(checked) })
              }
              aria-label={gt`Continue threads after restarts`}
            />
          }
        />
      </SettingsSection>

      <SettingsSection id="background" title={gt`Background activity`}>
        <BackgroundActivitySettingsRow />
        <SessionLifecycleSettings />
        <SettingsRow
          serverScoped
          settingKeys={["keepAwakeWhileAgentsWork"]}
          {...setting("keep-awake-while-agents-work")}
          description={gt`Closing the lid still puts the computer to sleep.`}
          resetAction={reset(
            "keepAwakeWhileAgentsWork",
            gt`Reset keep awake while agents work to default`,
          )}
          control={
            <ScopedSwitch
              settingKeys={["keepAwakeWhileAgentsWork"]}
              checked={settings.keepAwakeWhileAgentsWork}
              onCheckedChange={(checked) =>
                updateSettings({ keepAwakeWhileAgentsWork: Boolean(checked) })
              }
              aria-label={gt`Keep awake while agents work`}
            />
          }
        />
        <LidSleepSettings />
      </SettingsSection>

      <StorageCleanupSections />
    </SettingsPageContainer>
  );
}

export function AboutSettingsPanel() {
  const setting = useSearchableSetting();
  const gt = useGT();
  // The Welcome page sets up this computer, so it needs one.
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  return (
    <SettingsPageContainer>
      <SettingsSection id="about" title={gt`App`} hideTitle>
        <SettingsRow id={setting("app-version").id} title={<AboutVersionTitle />} />
        {primaryEnvironmentId === null ? null : (
          <SettingsRow
            {...setting("welcome-page")}
            description={gt`Check your agents and import projects.`}
            control={
              <Button size="sm" variant="outline" render={<Link to="/welcome" />}>
                <T context="verb, opens a page">Open</T>
              </Button>
            }
          />
        )}
        <SettingsRow
          {...setting("open-source-licenses")}
          control={
            <Button
              render={<Link to="/settings/open-source-licenses" />}
              size="sm"
              variant="outline"
            >
              <T>View licenses</T>
            </Button>
          }
        />
      </SettingsSection>
    </SettingsPageContainer>
  );
}
