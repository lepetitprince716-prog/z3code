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
    title: msg("Operate threads"),
    description: msg("Start, message, and stop threads."),
  },
  {
    scope: AuthSettingsWriteScope,
    title: msg("Change workstation settings"),
    description: msg("Edit workstation preferences and keybindings."),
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
      "Stop processes, free memory, reclaim database space, and change the sleep setting.",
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
    description: msg("Browse host files, search workspaces, and inspect local changes."),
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
    description: msg("Inspect pairing links and authorized clients."),
  },
  {
    scope: AuthAccessWriteScope,
    title: msg("Manage access"),
    description: msg("Issue and revoke credentials for other clients."),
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
  if (!input.connected)
    return resolve(msg("Connect to this workstation to view this session's permissions."));
  if (input.rejected)
    return resolve(msg("This workstation did not accept your session. Reconnect to try again."));
  return input.failed
    ? resolve(msg("Could not verify your permissions. Retrying automatically."))
    : resolve(msg("Checking permissions…"));
}
