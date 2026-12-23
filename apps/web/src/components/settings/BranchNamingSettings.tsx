import { formatWorktreeBranchName } from "@t3tools/shared/git";
import { useGT } from "gt-react";
import { DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts";

import { DraftInput } from "../ui/draft-input";
import { SettingsRow, SettingResetButton } from "./settingsLayout";
import { useSettingsScope } from "./SettingsScopeContext";
import { useSearchableSetting } from "./settingsSearch";
import {
  useScopedSettings,
  useScopedSettingsMixed,
  useUpdateScopedSettings,
} from "./useScopedSettings";

export function BranchNamingSettings() {
  const searchableSetting = useSearchableSetting();
  const gt = useGT();
  const settings = useScopedSettings();
  const { targets } = useSettingsScope();
  const scopeKey = targets.map((target) => `${target.environmentId}:${target.projectId}`).join(",");
  const updateSettings = useUpdateScopedSettings();
  const prefixMixed = useScopedSettingsMixed(["branchNamePrefix"]);
  const savedPrefix = prefixMixed ? "" : settings.branchNamePrefix;

  return (
    <SettingsRow
      serverScoped
      settingKeys={["branchNamePrefix"]}
      {...searchableSetting("worktree-branch-naming")}
      description={
        prefixMixed
          ? undefined
          : gt`New worktrees get a branch like ${{
              branch: formatWorktreeBranchName("4a1b2c3d", settings.branchNamePrefix),
            }}.`
      }
      wide
      resetAction={
        prefixMixed || settings.branchNamePrefix !== DEFAULT_SERVER_SETTINGS.branchNamePrefix ? (
          <SettingResetButton
            ariaLabel={gt`Reset branch prefix to default`}
            onClick={() =>
              updateSettings({ branchNamePrefix: DEFAULT_SERVER_SETTINGS.branchNamePrefix })
            }
          />
        ) : null
      }
      control={
        <DraftInput
          key={scopeKey}
          aria-label={gt`Branch prefix`}
          className="w-full @min-[32rem]/settings-row:w-64"
          size="sm"
          autoCapitalize="none"
          spellCheck={false}
          placeholder={
            prefixMixed ? gt({ context: "values differ across targets" })`Mixed` : gt`No prefix`
          }
          value={savedPrefix}
          onCommit={(next) => {
            const branchNamePrefix = next.trim();
            if (branchNamePrefix !== savedPrefix) updateSettings({ branchNamePrefix });
          }}
        />
      }
    />
  );
}
