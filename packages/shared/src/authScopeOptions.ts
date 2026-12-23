import {
  AuthAccessReadScope,
  AuthAccessWriteScope,
  AuthDiagnosticsReadScope,
  AuthEnvironmentMaintainScope,
  AuthFilesystemReadScope,
  AuthFilesystemWriteScope,
  type AuthGrantScope,
  AuthInstructionsManageScope,
  AuthOrchestrationOperateScope,
  AuthOrchestrationReadScope,
  AuthProvidersManageScope,
  AuthSettingsWriteScope,
  AuthSourceControlWriteScope,
  AuthTerminalOperateScope,
  AuthTerminalReadScope,
} from "@t3tools/contracts";
import { mFallback, msg } from "gt-i18n";
import type { M } from "gt-i18n";

export const AUTH_SCOPE_OPTIONS: ReadonlyArray<{
  readonly scope: AuthGrantScope;
  readonly title: string;
  readonly description: string;
}> = [
  {
    scope: AuthOrchestrationReadScope,
    title: msg("View workstation"),
    description: msg("Read threads, status, checkpoints, and configuration."),
  },
  {
    scope: AuthOrchestrationOperateScope,
    title: msg("Manage threads and projects"),
    description: msg(
      "Start, message, stop, archive and delete threads. Add, change and remove projects, scheduled tasks and task-list items.",
    ),
  },
  {
    scope: AuthSettingsWriteScope,
    title: msg("Change workstation settings"),
    description: msg(
      "Edit workstation settings and shortcuts, and run storage cleanup, which can delete worktrees.",
    ),
  },
  {
    scope: AuthProvidersManageScope,
    title: msg("Manage providers"),
    description: msg("Change provider settings and usage sources."),
  },
  {
    scope: AuthEnvironmentMaintainScope,
    title: msg("Maintain workstation"),
    description: msg(
      "Stop processes, free memory, reclaim database space (restarts z3code), and change the sleep setting.",
    ),
  },
  {
    scope: AuthDiagnosticsReadScope,
    title: msg("View diagnostics and usage"),
    description: msg("Read process diagnostics, resource history, and usage totals."),
  },
  {
    scope: AuthTerminalReadScope,
    title: msg("View terminals"),
    description: msg("Read existing terminal output and status."),
  },
  {
    scope: AuthTerminalOperateScope,
    title: msg("Use terminals"),
    description: msg("Create terminals and send input to running shells."),
  },
  {
    scope: AuthSourceControlWriteScope,
    title: msg("Manage branches and worktrees"),
    description: msg(
      "Create and switch branches, add and remove worktrees, and start Git repositories.",
    ),
  },
  {
    scope: AuthFilesystemReadScope,
    title: msg("Read files"),
    description: msg(
      "Browse this workstation's files, search workspaces, and inspect local changes.",
    ),
  },
  {
    scope: AuthFilesystemWriteScope,
    title: msg("Write files"),
    description: msg("Edit workspace files and save plans to disk."),
  },
  {
    scope: AuthInstructionsManageScope,
    title: msg("Edit instruction files"),
    description: msg(
      "Read and save each agent's instruction files and styles, user-level ones included.",
    ),
  },
  {
    scope: AuthAccessReadScope,
    title: msg("View access"),
    description: msg("View pairing links and authorized devices."),
  },
  {
    scope: AuthAccessWriteScope,
    title: msg("Manage access"),
    description: msg("Let other devices in and shut them out."),
  },
];

/** Shown instead of the granted scopes while they are unknown, so every surface says the same thing. */
export function sessionPermissionsUnavailableMessage(
  input: {
    readonly connected: boolean;
    /** The check errored; the client retries it while connected. */
    readonly failed: boolean;
    /** The environment answered that this session is not signed in; retrying will not change that. */
    readonly rejected: boolean;
  },
  resolve: M = mFallback,
): string {
  if (!input.connected) return resolve(msg("Connect to this workstation to see your permissions."));
  if (input.rejected)
    return resolve(msg("This workstation did not accept your sign-in. Reconnect to try again."));
  return input.failed
    ? resolve(msg("Couldn't verify your permissions. Retrying automatically."))
    : resolve(msg("Checking permissions…"));
}
