import type { EnvironmentConnectionPhase } from "../connection/presentation.ts";
import type { EnvironmentId, ServerConfig } from "@t3tools/contracts";
import { isAbsolutePath, isExplicitRelativePath, newProjectFolderName } from "@t3tools/shared/path";

import { ensureBrowseDirectoryPath, findProjectByPath } from "../state/projects.ts";
import type { EnvironmentProject } from "../state/models.ts";

export function canCreateProjectInEnvironment(
  connectionPhase: EnvironmentConnectionPhase | null | undefined,
): boolean {
  return connectionPhase === "connected";
}

/**
 * The requested environment when it can take a project, else the first that can. An explicit
 * request that cannot is not redirected elsewhere.
 */
export function resolveAddProjectEnvironment<
  T extends {
    readonly environmentId: EnvironmentId;
    readonly connectionState: EnvironmentConnectionPhase;
  },
>(environmentOptions: ReadonlyArray<T>, requestedEnvironmentId: EnvironmentId | null): T | null {
  return (
    environmentOptions.find(
      (environment) =>
        (requestedEnvironmentId === null || environment.environmentId === requestedEnvironmentId) &&
        canCreateProjectInEnvironment(environment.connectionState),
    ) ?? null
  );
}

export function availableScratchWorkspaceRoot(
  connectionPhase: EnvironmentConnectionPhase | null | undefined,
  serverConfig: Pick<ServerConfig, "scratchWorkspaceRoot"> | null | undefined,
): string | null {
  return canCreateProjectInEnvironment(connectionPhase)
    ? (serverConfig?.scratchWorkspaceRoot ?? null)
    : null;
}

export function getAddProjectInitialQuery(baseDirectory: string | null | undefined): string {
  const trimmed = baseDirectory?.trim() ?? "";
  if (trimmed.length === 0) return "~/";
  // A bare relative setting such as `Desktop/dev` means a folder under home. The browser
  // navigates `~/` but not `~\` home paths.
  const isAnchored =
    trimmed === "~" ||
    isAbsolutePath(trimmed) ||
    trimmed.startsWith("~/") ||
    isExplicitRelativePath(trimmed);
  return ensureBrowseDirectoryPath(isAnchored ? trimmed : `~/${trimmed}`);
}

export function getNewProjectPathPreview(newProjectsRoot: string, name: string): string {
  return `${ensureBrowseDirectoryPath(newProjectsRoot)}${newProjectFolderName(name)}`;
}

export function findExistingAddProject(input: {
  readonly projects: ReadonlyArray<EnvironmentProject>;
  readonly environmentId: EnvironmentId;
  readonly path: string;
}): EnvironmentProject | null {
  return (
    findProjectByPath(
      input.projects.filter((project) => project.environmentId === input.environmentId),
      input.path,
    ) ?? null
  );
}
