import { deriveProjectGroupLabel } from "@t3tools/client-runtime/state/project-grouping";
import type { ProjectIconOverride } from "@t3tools/contracts";
import { msg } from "gt-react";

import { m, type MessageResolver } from "../../i18n/messages";
import type {
  SidebarProjectGroupMember,
  SidebarProjectSnapshot,
} from "../../sidebarProjectGrouping";
import type { Project } from "../../types";

export const SCRATCH_PROJECT_TITLE = "No project";
const SCRATCH_PROJECT_ICON = {
  kind: "lucide",
  name: "message-square-dashed",
  color: "gray",
} as const satisfies ProjectIconOverride;

export function scopeProjectSettingsGroup(
  group: SidebarProjectSnapshot,
  members: readonly SidebarProjectGroupMember[],
): SidebarProjectSnapshot {
  const representative =
    members.find(
      (member) => member.environmentId === group.environmentId && member.id === group.id,
    ) ?? members[0]!;
  const displayName =
    members.length === group.memberProjects.length
      ? group.displayName
      : deriveProjectGroupLabel({ groupKey: group.projectKey, representative, members });
  return { ...group, ...representative, displayName, memberProjects: members };
}

export function projectGroupTitleNeedsUpdate(
  members: ReadonlyArray<Pick<Project, "title" | "hasCustomTitle">>,
  nextTitle: string,
): boolean {
  return members.some((member) => member.title !== nextTitle || member.hasCustomTitle !== true);
}

/** The name to show for a project. The folder of threads without one is named in the reader's language. */
export function projectDisplayName(
  project: Pick<Project, "title"> & Partial<Pick<Project, "isScratch" | "hasCustomTitle">>,
  resolve: MessageResolver = m,
): string {
  return project.isScratch && project.hasCustomTitle !== true
    ? resolve(msg("No project"))
    : project.title;
}

export function defaultProjectIcon(project: Pick<Project, "isScratch">) {
  return { faviconPath: null, projectIcon: project.isScratch ? SCRATCH_PROJECT_ICON : null };
}

export function hasDefaultProjectIcon(
  project: Pick<Project, "isScratch" | "faviconPath" | "projectIcon">,
): boolean {
  if (project.faviconPath != null) return false;
  const icon = project.projectIcon ?? null;
  if (!project.isScratch) return icon === null;
  return (
    icon?.kind === "lucide" &&
    icon.name === SCRATCH_PROJECT_ICON.name &&
    icon.color === SCRATCH_PROJECT_ICON.color
  );
}
