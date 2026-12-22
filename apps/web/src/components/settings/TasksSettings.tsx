import { DEFAULT_TASK_ACTOR_TEMPLATE, type TaskSettings } from "@t3tools/contracts";
import { resolvePastedPath } from "@t3tools/shared/path";
import { T, useGT } from "gt-react";
import { useRef } from "react";

import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { SettingsEmpty } from "./SettingsEmpty";
import { SettingsGroup } from "./SettingsGroup";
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
  const { scope, search, selectScope } = useSettingsScope();
  if (scope.kind === "project" || scope.kind === "checkout") {
    return (
      <SettingsPageContainer>
        <SettingsGroup>
          <SettingsEmpty
            title={gt`Tasks are set for each workstation`}
            description={gt`Projects can't override them.`}
          >
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                selectScope(search.machine === undefined ? {} : { machine: search.machine })
              }
            >
              <T>Show all projects</T>
            </Button>
          </SettingsEmpty>
        </SettingsGroup>
      </SettingsPageContainer>
    );
  }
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
  const edited = useRef(false);
  const draft = useRef("");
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
        <Input
          key={`${scopeKey}:${mixed}:${value}`}
          aria-label={label}
          className="w-full @min-[32rem]/settings-row:w-64"
          size="sm"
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
