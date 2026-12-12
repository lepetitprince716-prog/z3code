import { DEFAULT_TASK_ACTOR_TEMPLATE, type TaskSettings } from "@t3tools/contracts";
import { resolvePastedPath } from "@t3tools/shared/path";
import { useGT } from "gt-react";
import { useRef } from "react";

import { Input } from "../ui/input";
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
  const { scope } = useSettingsScope();
  if (scope.kind === "project" || scope.kind === "checkout") {
    return (
      <SettingsPageContainer>
        <p className="text-sm text-muted-foreground">
          {gt`Tasks are set for each machine, not for a project. Choose a machine to change them.`}
        </p>
      </SettingsPageContainer>
    );
  }
  return (
    <SettingsPageContainer>
      <SettingsSection id="tasks" title={gt`Task database`}>
        <TaskTextRow
          searchId="tasks-directory"
          field="directory"
          label={gt`Task directory`}
          description={gt`A project with its own .beads folder always uses it. Other projects show the tasks of this folder; leave it empty to turn tasks off for them.`}
          placeholder={gt`Off`}
          path
        />
        <TaskTextRow
          searchId="tasks-actor-template"
          field="actorTemplate"
          label={gt`Actor name`}
          description={gt`The name a claimed task is assigned to, built from {provider}, {model} and {thread}. Leave it empty to use the default.`}
          placeholder={DEFAULT_TASK_ACTOR_TEMPLATE}
        />
        <TaskTextRow
          searchId="tasks-waiting-labels"
          field="waitingLabelPattern"
          label={gt`Waiting label filter`}
          description={gt`Only blocked tasks with a matching label wait on you, for example wait:*. Leave it empty to show every blocked task.`}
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
  const edited = useRef(false);
  const draft = useRef("");
  const scopeKey = targets.map((target) => target.environmentId).join(",");
  const save = (next: string) => updateSettings({ tasks: { [field]: next } });

  return (
    <SettingsRow
      {...setting(searchId)}
      description={description}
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
        <Input
          key={`${scopeKey}:${mixed}:${value}`}
          aria-label={label}
          autoCapitalize="none"
          spellCheck={false}
          placeholder={mixed ? gt`Mixed` : placeholder}
          defaultValue={mixed ? "" : value}
          onFocus={(event) => {
            draft.current = event.target.value;
          }}
          onChange={(event) => {
            edited.current = true;
            if (path) {
              draft.current = resolvePastedPath(draft.current, event.target.value);
              event.target.value = draft.current;
            }
          }}
          onBlur={(event) => {
            const next = event.target.value.trim();
            if (edited.current && (mixed || next !== value)) save(next);
            edited.current = false;
          }}
        />
      }
    />
  );
}
