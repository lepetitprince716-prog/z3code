import { useScopedSettingsWriteAllowed } from "./useScopedSettings";
import { msg, T, useGT, useMessages, type Msg } from "gt-react";
import { useRef, useState } from "react";
import { type BackgroundActivityProfile } from "@t3tools/contracts";
import { DEFAULT_UNIFIED_SETTINGS } from "@t3tools/contracts/settings";
import { resolveServerBackgroundActivitySettings } from "@t3tools/shared/backgroundActivitySettings";
import * as Equal from "effect/Equal";
import {
  useScopedSettings,
  useScopedSettingsMixed,
  useUpdateScopedSettings,
} from "./useScopedSettings";
import { useSettingsScope } from "./SettingsScopeContext";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Switch } from "../ui/switch";
import {
  backgroundActivityOverrideSettings,
  backgroundActivitySharedPolicySettings,
  resolveBackgroundActivityProfileOption,
} from "./SettingsPanels.logic";
import { SettingResetButton, SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
import { SettingsSelect } from "./SettingsSelect";

const BACKGROUND_ACTIVITY_PROFILE_LABELS: Record<BackgroundActivityProfile, string> = {
  balanced: msg("Balanced"),
  performance: msg("Performance"),
  "battery-saver": msg("Battery saver"),
};

type BackgroundActivityProfileOption = BackgroundActivityProfile | "advanced";

const BACKGROUND_ACTIVITY_PROFILE_OPTION_LABELS: Record<
  BackgroundActivityProfileOption,
  string | Msg
> = {
  ...BACKGROUND_ACTIVITY_PROFILE_LABELS,
  advanced: msg({ context: "background activity profile" })`Custom`,
};

const BACKGROUND_ACTIVITY_PROFILES = ["balanced", "performance", "battery-saver"] as const;

const BACKGROUND_ACTIVITY_PROFILE_DESCRIPTIONS: Record<BackgroundActivityProfile, string> = {
  balanced: msg(
    "Pauses when nobody is using z3code, the workstation is locked or a device is low on power.",
  ),
  performance: msg("Runs while any client that needs the result is connected."),
  "battery-saver": msg("Pauses when a device is low on power."),
};

function resetBackgroundActivitySettings() {
  return {
    backgroundActivity: DEFAULT_UNIFIED_SETTINGS.backgroundActivity,
  };
}

function backgroundActivityProfileSettings(profile: BackgroundActivityProfile) {
  return {
    backgroundActivity: {
      schemaVersion: 1 as const,
      profile,
      overrides: {},
    },
  };
}

function BackgroundActivityAdvancedDialog({
  open,
  onOpenChange,
  finalFocus,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly finalFocus: () => HTMLElement | null;
}) {
  const gt = useGT();
  const m = useMessages();
  const canWriteSettings = useScopedSettingsWriteAllowed();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const resolvedBackgroundActivity = resolveServerBackgroundActivitySettings(settings);
  const activeProfile = resolvedBackgroundActivity.profile;
  return (
    <Dialog open={open && canWriteSettings} onOpenChange={onOpenChange}>
      <DialogPopup className="max-w-xl" finalFocus={finalFocus}>
        <DialogHeader>
          <DialogTitle>
            <T>Background activity</T>
          </DialogTitle>
        </DialogHeader>
        <DialogPanel>
          <fieldset disabled={!canWriteSettings} className="min-w-0">
            <SettingsRow
              title={gt`Policy`}
              description={m(BACKGROUND_ACTIVITY_PROFILE_DESCRIPTIONS[activeProfile])}
              control={
                <SettingsSelect
                  label={gt`Shared background policy`}
                  value={activeProfile}
                  options={BACKGROUND_ACTIVITY_PROFILES.map((value) => ({
                    value,
                    label: m(BACKGROUND_ACTIVITY_PROFILE_LABELS[value]),
                  }))}
                  onChange={(value) =>
                    updateSettings({
                      backgroundActivity: backgroundActivitySharedPolicySettings(settings, value),
                    })
                  }
                />
              }
            />
            <SettingsRow
              title={gt`Pause when a device is low on power`}
              control={
                <Switch
                  checked={resolvedBackgroundActivity.pauseWhenClientLowPower}
                  onCheckedChange={(checked) =>
                    updateSettings(
                      backgroundActivityOverrideSettings(settings.backgroundActivity, checked),
                    )
                  }
                  aria-label={gt`Pause when a device is low on power`}
                />
              }
            />
          </fieldset>
        </DialogPanel>
        <DialogFooter>
          <Button
            variant="outline"
            disabled={!canWriteSettings}
            onClick={() => updateSettings(resetBackgroundActivitySettings())}
          >
            <T>Reset all</T>
          </Button>
          <Button onClick={() => onOpenChange(false)}>
            <T>Done</T>
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

export function BackgroundActivitySettingsRow() {
  const searchableSetting = useSearchableSetting();
  const gt = useGT();
  const m = useMessages();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const { scope, environment } = useSettingsScope();
  const environmentId = environment?.environmentId ?? null;
  const isEnvironmentScope = scope.environmentIds.length === 1 && environmentId !== null;
  const [backgroundActivityDialogOpen, setBackgroundActivityDialogOpen] = useState(false);
  const profileTriggerRef = useRef<HTMLButtonElement>(null);
  const configureButtonRef = useRef<HTMLButtonElement>(null);
  const mixedBackgroundActivity = useScopedSettingsMixed(["backgroundActivity"]);
  const resolvedBackgroundActivity = resolveServerBackgroundActivitySettings(settings);
  const activeBackgroundActivityProfile = resolvedBackgroundActivity.profile;
  const backgroundActivityProfileOption = resolveBackgroundActivityProfileOption(settings);
  const backgroundActivityDescription =
    backgroundActivityProfileOption === "advanced"
      ? gt`Based on ${{ profile: m(BACKGROUND_ACTIVITY_PROFILE_LABELS[activeBackgroundActivityProfile]) }}.`
      : m(BACKGROUND_ACTIVITY_PROFILE_DESCRIPTIONS[resolvedBackgroundActivity.profile]);
  const canResetBackgroundActivity = !Equal.equals(
    settings.backgroundActivity,
    DEFAULT_UNIFIED_SETTINGS.backgroundActivity,
  );

  return (
    <SettingsRow
      serverScoped
      settingKeys={["backgroundActivity"]}
      {...searchableSetting("background-activity")}
      title={gt`Policy`}
      description={backgroundActivityDescription}
      resetAction={
        canResetBackgroundActivity ? (
          <SettingResetButton
            ariaLabel={gt`Reset background activity to default`}
            onClick={() => updateSettings(resetBackgroundActivitySettings())}
          />
        ) : null
      }
      control={
        <>
          {backgroundActivityProfileOption === "advanced" && isEnvironmentScope ? (
            <Button
              ref={configureButtonRef}
              size="sm"
              variant="ghost"
              aria-label={gt`Customize background activity`}
              onClick={() => setBackgroundActivityDialogOpen(true)}
            >
              <T>Edit</T>
            </Button>
          ) : null}
          <SettingsSelect<BackgroundActivityProfileOption>
            label={gt`Background activity profile`}
            triggerRef={profileTriggerRef}
            value={mixedBackgroundActivity ? null : backgroundActivityProfileOption}
            options={[
              ...BACKGROUND_ACTIVITY_PROFILES.map((value) => ({
                value,
                label: m(BACKGROUND_ACTIVITY_PROFILE_LABELS[value]),
              })),
              {
                value: "advanced",
                label: isEnvironmentScope
                  ? m(BACKGROUND_ACTIVITY_PROFILE_OPTION_LABELS.advanced)
                  : gt`Custom (one workstation)`,
                disabled: !isEnvironmentScope,
              },
            ]}
            onChange={(value) => {
              if (value === "advanced") setBackgroundActivityDialogOpen(true);
              else updateSettings(backgroundActivityProfileSettings(value));
            }}
          />
          <BackgroundActivityAdvancedDialog
            open={backgroundActivityDialogOpen && isEnvironmentScope}
            onOpenChange={setBackgroundActivityDialogOpen}
            finalFocus={() => configureButtonRef.current ?? profileTriggerRef.current}
          />
        </>
      }
    />
  );
}
