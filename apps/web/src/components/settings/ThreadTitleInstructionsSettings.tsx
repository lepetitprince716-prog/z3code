import { useGT } from "gt-react";

import { DraftTextarea } from "../ui/draft-input";
import { SettingsRow, SettingResetButton } from "./settingsLayout";
import { useSettingsScope } from "./SettingsScopeContext";
import { useSearchableSetting } from "./settingsSearch";
import {
  useScopedSettings,
  useScopedSettingsMixed,
  useUpdateScopedSettings,
} from "./useScopedSettings";

export function ThreadTitleInstructionsSettings() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const { targets } = useSettingsScope();
  const scopeKey = targets.map((target) => `${target.environmentId}:${target.projectId}`).join(",");
  const updateSettings = useUpdateScopedSettings();
  const mixed = useScopedSettingsMixed(["threadTitleInstructions"]);
  const saved = mixed ? "" : settings.threadTitleInstructions;

  return (
    <SettingsRow
      serverScoped
      settingKeys={["threadTitleInstructions"]}
      {...searchableSetting("thread-title-instructions")}
      resetAction={
        mixed || settings.threadTitleInstructions !== "" ? (
          <SettingResetButton
            ariaLabel={gt`Reset thread title instructions to default`}
            onClick={() => updateSettings({ threadTitleInstructions: "" })}
          />
        ) : null
      }
    >
      <div className="mt-2 pb-1">
        <DraftTextarea
          key={scopeKey}
          aria-label={gt`Thread title instructions`}
          rows={3}
          value={saved}
          placeholder={
            mixed
              ? gt`Mixed. Enter instructions to apply to everything selected.`
              : gt`Keep titles to a few words. Lead with the main subject.`
          }
          onCommit={(next) => {
            const threadTitleInstructions = next.trim();
            if (threadTitleInstructions !== saved) updateSettings({ threadTitleInstructions });
          }}
        />
      </div>
    </SettingsRow>
  );
}
