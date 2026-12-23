import { AuthOrchestrationOperateScope, EnvironmentId } from "@t3tools/contracts";
import { resolvePastedPath } from "@t3tools/shared/path";
import { Link, useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { PinIcon, PlusIcon } from "lucide-react";

import { openCommandPalette } from "../../commandPaletteBus";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { useEnvironments } from "../../state/environments";
import { useEnvironmentsWithScope } from "../../state/session";
import { ProjectFavicon } from "../ProjectFavicon";
import { Button } from "../ui/button";
import { DraftInput } from "../ui/draft-input";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { ProjectActionsSettings } from "./ProjectActionsSettings";
import { ProjectSettingsPanel } from "./ProjectSettingsPanel";
import { SettingsEmpty } from "./SettingsEmpty";
import { SettingsGroup } from "./SettingsGroup";
import { SettingsListRow } from "./SettingsListRow";
import { useSettingsScope } from "./SettingsScopeContext";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";
import {
  ALL_ENVIRONMENTS_VALUE,
  projectScopeMenuGroups,
  selectEnvironmentAxis,
  settingsScopeProjectMachines,
} from "./settingsScopeAxis";
import { useSearchableSetting } from "./settingsSearch";
import {
  useScopedSettings,
  useScopedSettingsMixed,
  useUpdateScopedSettings,
} from "./useScopedSettings";
import { useSettingReset } from "./useSettingReset";

export function ProjectsSettings() {
  const { search: value, scope, selectScope } = useSettingsScope();
  const unavailable =
    scope.kind === "unavailable" ? (
      <SettingsPageContainer>
        <SettingsGroup>
          <SettingsEmpty title={scope.message}>
            {value.machine || value.checkout ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => selectScope(selectEnvironmentAxis(value, ALL_ENVIRONMENTS_VALUE))}
              >
                <T>Show all workstations</T>
              </Button>
            ) : null}
          </SettingsEmpty>
        </SettingsGroup>
      </SettingsPageContainer>
    ) : null;
  // Keep the panel mounted so it can follow members when regrouping changes the project key.
  const projectScope =
    scope.kind === "project" ||
    scope.kind === "checkout" ||
    (scope.kind === "unavailable" &&
      (scope.reason === "project-missing" || scope.reason === "checkout-missing"));
  if (value.project && projectScope) {
    return (
      <ProjectSettingsPanel
        projectKey={value.project}
        environmentId={value.machine ? EnvironmentId.make(value.machine) : null}
        checkoutKey={value.checkout ?? null}
        unavailable={unavailable}
      />
    );
  }
  return unavailable ?? <ProjectListPage />;
}

function ProjectListPage() {
  const gt = useGT();
  const navigate = useNavigate();
  const { search, groups, environment } = useSettingsScope();
  const { environments } = useEnvironments();
  const projects = projectScopeMenuGroups(groups, search);
  const canAdd = useEnvironmentsWithScope(environments, AuthOrchestrationOperateScope).size > 0;
  const active = projects.filter((project) => !project.archived);
  const archived = projects.filter((project) => project.archived);

  const row = (project: SidebarProjectSnapshot) => (
    <SettingsListRow
      key={project.projectKey}
      detailKey={project.projectKey}
      icon={<ProjectFavicon project={project} className="size-5" />}
      title={project.displayName}
      titleSuffix={
        project.pinned ? (
          <PinIcon
            aria-label={gt({ context: "project state" })`Pinned`}
            className="size-3 shrink-0 text-muted-foreground"
          />
        ) : null
      }
      subtitle={
        environments.length > 1
          ? `${settingsScopeProjectMachines(project, environments).join(", ")} · ${project.workspaceRoot}`
          : project.workspaceRoot
      }
      onOpen={() =>
        void navigate({
          to: "/settings/projects",
          search: () => ({
            project: project.projectKey,
            machine: search.machine,
            checkout: undefined,
          }),
          hash: "",
          state: { settingsDetail: true },
        })
      }
    />
  );

  return (
    <SettingsPageContainer
      actions={
        <>
          {environment && canAdd ? (
            <Button
              size="sm"
              variant="ghost"
              render={<Link to="/welcome" hash={`projects:${environment.environmentId}`} />}
              aria-label={gt`Import projects and their threads`}
            >
              <T context="button, finds existing projects on the workstation">Import…</T>
            </Button>
          ) : null}
          <SharedTooltipTrigger
            render={
              <Button
                size="sm"
                variant="outline"
                aria-label={gt`Add project`}
                aria-disabled={!canAdd || undefined}
                onClick={canAdd ? () => openCommandPalette({ open: "add-project" }) : undefined}
              />
            }
            label={gt`This connection cannot add projects.`}
            disabled={canAdd}
          >
            <PlusIcon />
            <span className="max-sm:sr-only">
              <T>Add project</T>
            </span>
          </SharedTooltipTrigger>
        </>
      }
    >
      <SettingsSection id="projects" title={gt`Projects`} hideTitle>
        {projects.length === 0 ? (
          <SettingsEmpty
            title={gt`No projects yet`}
            description={gt`A project is a folder your agents work in.`}
          />
        ) : (
          active.map(row)
        )}
      </SettingsSection>
      {archived.length > 0 ? (
        <SettingsSection title={gt({ context: "projects that are archived" })`Archived`}>
          {archived.map(row)}
        </SettingsSection>
      ) : null}
      <ProjectActionsSettings />
      <NewProjectsSection />
    </SettingsPageContainer>
  );
}

function NewProjectsSection() {
  const gt = useGT();
  const setting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const mixed = useScopedSettingsMixed(["addProjectBaseDirectory"]);
  const reset = useSettingReset();
  return (
    <SettingsSection id="new-projects" title={gt`New projects`}>
      <SettingsRow
        serverScoped
        settingKeys={["addProjectBaseDirectory"]}
        wide
        {...setting("add-project-starts-in")}
        resetAction={reset(
          "addProjectBaseDirectory",
          gt`Reset add project base directory to default`,
        )}
        control={
          <DraftInput
            size="sm"
            className="w-full @min-[32rem]/settings-row:w-64"
            value={mixed ? "" : settings.addProjectBaseDirectory}
            onCommit={(next) => updateSettings({ addProjectBaseDirectory: next })}
            normalizeDraft={resolvePastedPath}
            placeholder={mixed ? gt`Mixed` : "~/"}
            spellCheck={false}
            aria-label={gt`Add project base directory`}
          />
        }
      />
    </SettingsSection>
  );
}
