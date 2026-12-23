import { DEFAULT_TASK_ACTOR_TEMPLATE, type TaskSettings } from "@t3tools/contracts";
import { resolvePastedPath } from "@t3tools/shared/path";
import { useGT } from "gt-react";

import { DraftInput } from "../ui/draft-input";
import { useSettingsScope } from "./SettingsScopeContext";
import {
  SettingResetButton,
  SettingsPageContainer,
  SettingsRow,
  SettingsSection,
} from "./settingsLayout";
import { useSearchableSetting, type SettingsSearchItemId } from "./settingsSearch";
import {
  useScopedSettings,
  useScopedSettingsMixed,
  useUpdateScopedSettings,
} from "./useScopedSettings";

export function TasksSettingsPanel() {
  const gt = useGT();
  return (
    <SettingsPageContainer>
      <SettingsSection id="tasks" title={gt`Task database`} hideTitle>
        <TaskTextRow
          searchId="tasks-directory"
          field="directory"
          label={gt`Task directory`}
          description={gt`For projects without their own .beads folder. Empty turns tasks off for them.`}
          placeholder={gt`Off`}
          path
        />
        <TaskTextRow
          searchId="tasks-actor-template"
          field="actorTemplate"
          label={gt`Actor name`}
          description={gt`Claimed tasks are assigned to this name. {provider}, {model} and {thread} are filled in.`}
          placeholder={DEFAULT_TASK_ACTOR_TEMPLATE}
        />
        <TaskTextRow
          searchId="tasks-waiting-labels"
          field="waitingLabelPattern"
          label={gt`Waiting label filter`}
          description={gt`Only blocked tasks with a matching label wait for you, for example wait:*.`}
          placeholder={gt`All blocked tasks`}
        />
      </SettingsSection>
    </SettingsPageContainer>
  );
}

function TaskTextRow({
  searchId,
  field,
  label,
  description,
  placeholder,
  path = false,
}: {
  readonly searchId: SettingsSearchItemId;
  readonly field: keyof TaskSettings;
  readonly label: string;
  readonly description: string;
  readonly placeholder: string;
  readonly path?: boolean;
}) {
  const setting = useSearchableSetting();
  const gt = useGT();
  const { targets } = useSettingsScope();
  const value = useScopedSettings((settings) => settings.tasks[field]);
  const updateSettings = useUpdateScopedSettings();
  const mixed = useScopedSettingsMixed(["tasks"]);
  const saved = mixed ? "" : value;
  const scopeKey = targets.map((target) => target.environmentId).join(",");
  const save = (next: string) => updateSettings({ tasks: { [field]: next } });

  return (
    <SettingsRow
      {...setting(searchId)}
      description={description}
      wide
      serverScoped
      settingKeys={["tasks"]}
      resetAction={
        mixed || value !== "" ? (
          <SettingResetButton
            ariaLabel={gt`Reset ${{ setting: label }}`}
            onClick={() => save("")}
          />
        ) : null
      }
      control={
        <DraftInput
          key={scopeKey}
          aria-label={label}
          className="w-full @min-[32rem]/settings-row:w-64"
          size="sm"
          autoCapitalize="none"
          spellCheck={false}
          placeholder={mixed ? gt`Mixed` : placeholder}
          value={saved}
          {...(path ? { normalizeDraft: resolvePastedPath } : {})}
          onCommit={(draft) => {
            const next = draft.trim();
            if (next !== saved) save(next);
          }}
        />
      }
    />
  );
}
