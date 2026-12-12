import type { EnvironmentConnectionPhase } from "../connection/presentation.ts";
import type {
  CommandId,
  EnvironmentId,
  ProjectMutation,
  ProjectTrackedFolder,
  ProjectId,
  ServerConfig,
} from "@t3tools/contracts";
import { isAbsolutePath, isExplicitRelativePath, newProjectFolderName } from "@t3tools/shared/path";

import {
  ensureBrowseDirectoryPath,
  findProjectByPath,
  inferProjectTitleFromPath,
  isExplicitRelativeProjectPath,
  isUnsupportedWindowsProjectPath,
  resolveProjectPathForDispatch,
} from "../state/projects.ts";
import type { EnvironmentProject } from "../state/models.ts";
import { mFallback, msg } from "gt-i18n";
import type { M } from "gt-i18n";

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

export function resolveAddProjectPath(
  input: {
    readonly rawPath: string;
    readonly currentProjectCwd?: string | null;
    readonly platform: string;
  },
  resolve: M = mFallback,
): { readonly ok: true; readonly path: string } | { readonly ok: false; readonly error: string } {
  const rawPath = input.rawPath.trim();
  if (rawPath.length === 0) {
    return { ok: false, error: resolve(msg("Enter a project path.")) };
  }
  if (isUnsupportedWindowsProjectPath(rawPath, input.platform)) {
    return {
      ok: false,
      error: resolve(msg("Windows-style paths are only supported on Windows environments.")),
    };
  }
  if (isExplicitRelativeProjectPath(rawPath) && !input.currentProjectCwd) {
    return {
      ok: false,
      error: resolve(msg("Relative paths require an active project in this environment.")),
    };
  }
  const path = resolveProjectPathForDispatch(rawPath, input.currentProjectCwd, input.platform);
  return path.length === 0
    ? { ok: false, error: resolve(msg("Enter a project path.")) }
    : { ok: true, path };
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

export function buildProjectCreateCommand(input: {
  readonly commandId: CommandId;
  readonly projectId: ProjectId;
  readonly workspaceRoot: string;
  readonly trackedFolders?: ReadonlyArray<ProjectTrackedFolder>;
}): Extract<ProjectMutation, { type: "project.create" }> {
  return {
    type: "project.create",
    commandId: input.commandId,
    projectId: input.projectId,
    title: inferProjectTitleFromPath(input.workspaceRoot),
    workspaceRoot: input.workspaceRoot,
    createWorkspaceRootIfMissing: true,
    defaultModelSelection: null,
    ...(input.trackedFolders === undefined || input.trackedFolders.length === 0
      ? {}
      : { trackedFolders: input.trackedFolders }),
  };
}
