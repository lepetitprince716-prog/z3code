import type { EnvironmentId } from "@t3tools/contracts";
import { groupIconFallbacks } from "@t3tools/client-runtime/state/project-grouping";
import { projectSearchPathTerm } from "@t3tools/shared/paletteSearch";
import { msg } from "gt-react";

import { m, type MessageResolver } from "../i18n/messages";
import type { SidebarProjectSnapshot } from "../sidebarProjectGrouping";
import {
  buildCommandPaletteProjectMetadata,
  buildProjectActionItems,
  type CommandPaletteItemPin,
  type CommandPaletteProject,
  ITEM_ICON_CLASS,
} from "./CommandPalette.logic";
import { ProjectFavicon } from "./ProjectFavicon";
import { MiddleTruncate } from "./ui/middle-truncate";

export interface CommandPaletteProjectLocation {
  readonly kind: "local" | "remote";
  readonly label: string;
}

interface ProjectItemsInput {
  readonly projects: ReadonlyArray<CommandPaletteProject>;
  readonly projectGroupByTargetKey: ReadonlyMap<string, SidebarProjectSnapshot>;
  readonly locationByEnvironmentId: ReadonlyMap<EnvironmentId, CommandPaletteProjectLocation>;
  readonly runProject: (project: CommandPaletteProject) => Promise<void>;
  readonly pin?: (project: CommandPaletteProject) => CommandPaletteItemPin | null;
}

/** Its folder, after the machine's name when there is more than this one. */
function projectPlace(input: ProjectItemsInput, project: CommandPaletteProject) {
  const location = input.locationByEnvironmentId.get(project.environmentId);
  const place =
    location && (input.locationByEnvironmentId.size > 1 || location.kind === "remote")
      ? `${location.label} · ${project.workspaceRoot}`
      : project.workspaceRoot;
  return <MiddleTruncate value={place} showTitle={false} />;
}

/** A grouped project shows a nested checkout's icon when its own has none, as the sidebar does. */
function projectFaviconIcon(input: ProjectItemsInput) {
  return (project: CommandPaletteProject) => (
    <ProjectFavicon
      project={project}
      fallbackProjects={groupIconFallbacks(
        input.projectGroupByTargetKey.get(`${project.environmentId}:${project.id}`)
          ?.memberProjects ?? [],
        project,
      )}
      className={ITEM_ICON_CLASS}
    />
  );
}

/** Projects as root search results; a grouped project matches on every member. */
export function buildProjectSearchItems(input: ProjectItemsInput, resolve: MessageResolver = m) {
  const membersOf = (project: CommandPaletteProject) =>
    input.projectGroupByTargetKey.get(`${project.environmentId}:${project.id}`)?.memberProjects ?? [
      project,
    ];
  return buildProjectActionItems({
    projects: input.projects,
    valuePrefix: "project",
    searchTerms: (project) =>
      buildCommandPaletteProjectMetadata(
        {
          projects: membersOf(project),
          locationByEnvironmentId: input.locationByEnvironmentId,
        },
        resolve,
      ).searchTerms,
    describe: (project) => {
      const members = membersOf(project);
      if (members.length === 1) return projectPlace(input, project);
      const { environmentLabels } = buildCommandPaletteProjectMetadata(
        { projects: members, locationByEnvironmentId: input.locationByEnvironmentId },
        resolve,
      );
      return environmentLabels.join(" · ");
    },
    icon: projectFaviconIcon(input),
    runProject: input.runProject,
    ...(input.pin ? { pin: input.pin } : {}),
  });
}

const NEW_THREAD_IN_PREFIX = "new-thread-in";

export const newThreadInValue = (project: Pick<CommandPaletteProject, "environmentId" | "id">) =>
  `${NEW_THREAD_IN_PREFIX}:${project.environmentId}:${project.id}`;

/** Projects as targets of the "New thread in…" submenu. */
export function buildNewThreadInProjectItems(
  input: ProjectItemsInput & { readonly currentProjectKey: string | null },
  resolve: MessageResolver = m,
) {
  return buildProjectActionItems({
    projects: input.projects,
    valuePrefix: NEW_THREAD_IN_PREFIX,
    searchTerms: (project) => {
      const group = input.projectGroupByTargetKey.get(`${project.environmentId}:${project.id}`);
      const location = input.locationByEnvironmentId.get(project.environmentId);
      return [
        ...(group?.memberProjects.flatMap((member) => {
          const pathTerm = projectSearchPathTerm(member.workspaceRoot);
          return pathTerm ? [member.title, pathTerm] : [member.title];
        }) ?? []),
        ...(location ? [location.label] : []),
      ];
    },
    describe: (project) =>
      input.currentProjectKey === `${project.environmentId}:${project.id}`
        ? resolve(msg({ context: "this project is the current one" })`Current`)
        : projectPlace(input, project),
    icon: projectFaviconIcon(input),
    rootTitle: (project) => resolve(msg`New thread in ${{ project: project.displayName }}`),
    runProject: input.runProject,
    ...(input.pin ? { pin: input.pin } : {}),
  });
}
