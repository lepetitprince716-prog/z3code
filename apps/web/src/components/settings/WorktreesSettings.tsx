import { CommitWritingSettingsSection } from "./CommitWritingSettings";
import { useGT } from "gt-react";

import { BranchNamingSettings } from "./BranchNamingSettings";
import { useSettingsScope } from "./SettingsScopeContext";
import { SettingsPageContainer, SettingsSection } from "./settingsLayout";
import { WorktreeCleanupSection, WorktreesDirectoryRow } from "./StorageSettings";

export function WorktreesSettingsPanel() {
  const gt = useGT();
  const { scope } = useSettingsScope();
  const isProjectScope = scope.kind === "project" || scope.kind === "checkout";

  return (
    <SettingsPageContainer>
      {!isProjectScope && (
        <SettingsSection
          id="worktree-creation"
          title={gt({ context: "settings section about creating worktrees" })`Creation`}
        >
          <WorktreesDirectoryRow />
        </SettingsSection>
      )}
      <SettingsSection id="worktree-branches" title={gt`Branches`}>
        <BranchNamingSettings />
        <CommitWritingSettingsSection />
      </SettingsSection>
      <WorktreeCleanupSection />
    </SettingsPageContainer>
  );
}
