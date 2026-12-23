/**
 * What a person reads for an error from `@t3tools/contracts`, or for a pairing address that
 * `@t3tools/shared/remote` could not read. Its `message` stays as written there, for logs and other
 * clients; this table says the same in the interface's language.
 */
import {
  EDITORS,
  type AcpRegistryOperationError,
  type AgentSessionImportProjectChangedError,
  type AgentSessionImportProjectNotFoundError,
  type AgentSessionScanError,
  type AgentToolsListError,
  type AssetAccessError,
  type AttachmentUploadSigningKeyError,
  type AuthAccessStreamError,
  type AuthEnvironmentScope,
  type AuthMcpApprovalError,
  type BrowserBackendError,
  type DatabaseReclaimError,
  type EditorId,
  type EnvironmentAuthorizationError,
  type EnvironmentHttpCommonError,
  type EnvironmentInternalErrorReason,
  type EnvironmentRequestInvalidReason,
  type ExternalLauncherError,
  type FilesystemBrowseError,
  type GitManagerServiceError,
  type InstructionsError,
  type JobError,
  type KeybindingsConfigError,
  type OrchestrationDispatchCommandError,
  type OrchestrationGetWorkflowScriptError,
  type OrchestrationSearchThreadsError,
  type OrchestrationV2CheckpointUnavailableError,
  type OrchestrationV2CommandOutputError,
  type OrchestrationV2DispatchCommandError,
  type OrchestrationV2ForceStopThreadError,
  type OrchestrationV2GetNativeChildWorkError,
  type OrchestrationV2GetShellSnapshotError,
  type OrchestrationV2GetThreadProjectionError,
  type OrchestrationV2SearchThreadError,
  type OrchestrationV2StopWorkflowError,
  type OrchestrationV2ThreadLaunchError,
  type OrchestrationWorkflowFileError,
  type OrchestratorMcpFailure,
  type PeerLinkError,
  type PersistChatAttachmentsError,
  type PreviewStopLocalServerError,
  type ProjectListEntriesError,
  type ProjectMutationError,
  type ProjectReadFileError,
  type ProjectSearchContentsError,
  type ProjectSearchEntriesError,
  type ProjectWriteFileError,
  type ProviderSetupError,
  type ScheduledTaskError,
  type TaskFolderError,
  type TasksError,
  type TerminalError,
  type TerminalProcessChangedError,
  type TextGeneratorError,
  type TranslateReasoningError,
  type TurnMetersReadError,
  type UsageReadError,
  type VcsError,
  type WorkspaceFoldersError,
} from "@t3tools/contracts";
import type { ServerSettingsError } from "@t3tools/contracts/settings";
import type { RemotePairingTargetError } from "@t3tools/shared/remote";
import { msg } from "gt-i18n";

import {
  GIT_FAILURES,
  knownServerText,
  PROJECT_GONE,
  providerName,
  serverText,
} from "./serverSentences.ts";
import type { Marked, MarkedText } from "./translatable.ts";

const TRY_AGAIN = msg("Try again.");

const editorName = (id: EditorId): string => EDITORS.find((editor) => editor.id === id)!.label;

const MISSING_PERMISSIONS: Partial<Record<string, string>> = {
  "orchestration:read": msg("This connection cannot view the workstation."),
  "orchestration:operate": msg("This connection cannot manage threads and projects."),
  "settings:write": msg("This connection cannot change workstation settings."),
  "providers:manage": msg("This connection cannot manage providers."),
  "environment:maintain": msg("This connection cannot maintain the workstation."),
  "diagnostics:read": msg("This connection cannot view diagnostics and usage."),
  "terminal:read": msg("This connection cannot view terminals."),
  "terminal:operate": msg("This connection cannot use terminals."),
  "source-control:write": msg("This connection cannot manage branches and worktrees."),
  "filesystem:read": msg("This connection cannot read files."),
  "filesystem:write": msg("This connection cannot write files."),
  "instructions:manage": msg("This connection cannot edit instruction files."),
  "access:read": msg("This connection cannot view who has access."),
  "access:write": msg("This connection cannot manage access."),
} satisfies Partial<Record<AuthEnvironmentScope, string>>;

function missingPermission(error: {
  readonly requiredScope: AuthEnvironmentScope;
  readonly requiredPermission?: string;
}): MarkedText {
  const permission = error.requiredPermission ?? error.requiredScope;
  return [
    MISSING_PERMISSIONS[permission] ?? msg`This connection requires ${{ scope: permission }}.`,
    msg("Pair this device again with a link that allows it."),
  ];
}

const REJECTED_REQUESTS: Record<EnvironmentRequestInvalidReason, string> = {
  invalid_scope: msg("The workstation doesn't know one of these permissions."),
  scope_not_granted: msg("This connection can't grant a permission it doesn't have."),
  invalid_command: msg(
    "The workstation didn't accept this request. Reload the page and try again.",
  ),
  invalid_history_cursor: msg("Couldn't load the earlier messages. Reload the page and try again."),
  thread_transcript_too_large: msg("This thread is too long to load in full."),
  session_key_required: msg("This sign-in can't be used here. Pair this device again."),
};

const SIGN_IN_FAILED = msg("Couldn't finish signing in to the workstation. Try again.");
const THREAD_FAILED = msg("Couldn't load this thread. Try again.");

const WORKSTATION_FAILURES: Record<EnvironmentInternalErrorReason, string> = {
  bootstrap_validation_failed: SIGN_IN_FAILED,
  browser_session_issuance_failed: SIGN_IN_FAILED,
  browser_session_cookie_failed: SIGN_IN_FAILED,
  access_token_issuance_failed: SIGN_IN_FAILED,
  websocket_ticket_issuance_failed: SIGN_IN_FAILED,
  pairing_credential_issuance_failed: msg("Couldn't create the pairing code. Try again."),
  pairing_links_load_failed: msg("Couldn't load the pairing links."),
  pairing_link_revoke_failed: msg("Couldn't revoke the pairing link. Try again."),
  client_sessions_load_failed: msg("Couldn't load the devices that have access."),
  client_session_revoke_failed: msg("Couldn't revoke the device's access. Try again."),
  project_snapshot_failed: msg("Couldn't load the projects."),
  project_mutation_failed: msg("Couldn't change the project. Try again."),
  orchestration_snapshot_failed: msg("Couldn't load the threads."),
  orchestration_thread_snapshot_failed: THREAD_FAILED,
  orchestration_thread_bounded_snapshot_failed: THREAD_FAILED,
  orchestration_thread_history_failed: msg("Couldn't load the earlier messages. Try again."),
  internal_error: msg("Something went wrong on the workstation. Try again."),
};

type EntriesError =
  | ProjectSearchEntriesError
  | ProjectSearchContentsError
  | ProjectListEntriesError;

const projectFolderGone = (path: string): Marked =>
  msg`Couldn't find the project's folder ${{ path }}. It may have been moved or deleted.`;

function entriesFailure(error: EntriesError, otherwise: string): MarkedText {
  const path = error.normalizedCwd ?? error.cwd ?? "";
  switch (error.failure) {
    case "workspace_root_not_found":
      return [projectFolderGone(path)];
    case "workspace_root_not_directory":
      return [msg`${{ path }} is not a folder.`];
    case "workspace_root_stat_failed":
      return [msg`Couldn't read ${{ path }}. Check that you have access to it.`];
    case "workspace_root_create_failed":
      return [msg`Couldn't create the folder ${{ path }}.`];
    case "search_index_scan_timed_out":
      return [msg("This project is still being read. Try again in a moment.")];
    default:
      return [otherwise];
  }
}

function fileFailure(
  error: ProjectReadFileError | ProjectWriteFileError,
  otherwise: Marked,
): Marked {
  if (error.operation === "realpath-workspace-root") return projectFolderGone(error.cwd ?? "");
  const path = error.relativePath ?? "";
  switch (error.failure) {
    case "workspace_path_outside_root":
    case "resolved_path_outside_root":
      return msg`${{ path }} is outside the project's folder.`;
    case "path_not_file":
      return msg`${{ path }} is not a file.`;
    case "binary_file":
      return msg`${{ path }} is not a text file.`;
    default:
      return otherwise;
  }
}

function missingAsset(path: string | undefined): Marked {
  return path === undefined
    ? msg("Couldn't find the file. It may have been moved or deleted.")
    : msg`Couldn't find ${{ path }}. It may have been moved or deleted.`;
}

const workflowFailure = (error: { readonly reason: string }): MarkedText => [
  error.reason === "not-found"
    ? msg("Couldn't find the workflow's file. It may have been deleted.")
    : msg("Couldn't read the workflow's file."),
];

type ContractError =
  | AcpRegistryOperationError
  | AgentSessionImportProjectChangedError
  | AgentSessionImportProjectNotFoundError
  | AgentSessionScanError
  | AgentToolsListError
  | Exclude<AssetAccessError, { readonly _tag: `AssetProjectFavicon${string}` }>
  | AttachmentUploadSigningKeyError
  | AuthAccessStreamError
  | AuthMcpApprovalError
  | BrowserBackendError
  | DatabaseReclaimError
  | EnvironmentAuthorizationError
  | EnvironmentHttpCommonError
  | ExternalLauncherError
  | FilesystemBrowseError
  | GitManagerServiceError
  | InstructionsError
  | JobError
  | KeybindingsConfigError
  | OrchestrationDispatchCommandError
  | OrchestrationGetWorkflowScriptError
  | OrchestrationSearchThreadsError
  | OrchestrationV2CheckpointUnavailableError
  | OrchestrationV2CommandOutputError
  | OrchestrationV2DispatchCommandError
  | OrchestrationV2ForceStopThreadError
  | OrchestrationV2GetNativeChildWorkError
  | OrchestrationV2GetShellSnapshotError
  | OrchestrationV2GetThreadProjectionError
  | OrchestrationV2SearchThreadError
  | OrchestrationV2StopWorkflowError
  | OrchestrationV2ThreadLaunchError
  | OrchestrationWorkflowFileError
  | OrchestratorMcpFailure
  | PeerLinkError
  | PersistChatAttachmentsError
  | PreviewStopLocalServerError
  | ProjectListEntriesError
  | ProjectMutationError
  | ProjectReadFileError
  | ProjectSearchContentsError
  | ProjectSearchEntriesError
  | ProjectWriteFileError
  | ProviderSetupError
  | RemotePairingTargetError
  | ScheduledTaskError
  | ServerSettingsError
  | TaskFolderError
  | TasksError
  | Exclude<TerminalError, TerminalProcessChangedError>
  | TextGeneratorError
  | TranslateReasoningError
  | TurnMetersReadError
  | UsageReadError
  | VcsError
  | WorkspaceFoldersError;

/** Undefined leaves the error's own `message` on screen. */
const CONTRACT_ERROR_TEXT: {
  readonly [Tag in ContractError["_tag"]]: (
    error: Extract<ContractError, { readonly _tag: Tag }>,
  ) => MarkedText | undefined;
} = {
  ExternalLauncherUnknownEditorError: ({ editor }) => [
    msg`Couldn't find an editor called ${{ editor }}. Choose another one.`,
  ],
  ExternalLauncherUnsupportedEditorError: ({ editor }) => [
    editor === "file-manager"
      ? msg("Couldn't find a file manager on the workstation.")
      : msg`${{ editor: editorName(editor) }} can't be opened on the workstation. Choose another editor.`,
  ],
  ExternalLauncherCommandNotFoundError: ({ editor, command }) => [
    editor === "file-manager"
      ? msg`Couldn't open the file manager. The workstation has no ${{ command }} command.`
      : msg`Couldn't find ${{ editor: editorName(editor) }} on the workstation. Install it with its ${{ command }} command, or choose another editor.`,
  ],
  ExternalLauncherUnsupportedTargetError: ({ editor }) => [
    msg`${{ editor: editorName(editor) }} can't open a path with line breaks or double quotes in it.`,
  ],
  ExternalLauncherRevealTargetMissingError: ({ target }) => [missingAsset(target)],
  ExternalLauncherBrowserSpawnError: ({ target }) => [
    msg`Couldn't open ${{ target }} in the browser.`,
  ],
  ExternalLauncherEditorSpawnError: ({ editor, target }) => [
    editor === "file-manager"
      ? msg`Couldn't open ${{ target }} in the file manager.`
      : msg`Couldn't open ${{ target }} in ${{ editor: editorName(editor) }}.`,
  ],
  TerminalCwdNotFoundError: ({ cwd }) => [
    msg`Couldn't open the terminal because its folder ${{ cwd }} no longer exists. Restore the folder, then try again.`,
  ],
  TerminalCwdNotDirectoryError: ({ cwd }) => [
    msg`Couldn't open a terminal in ${{ cwd }} because it is not a folder.`,
  ],
  TerminalCwdStatError: ({ cwd }) => [
    msg`Couldn't open a terminal in ${{ cwd }}. Check that you have access to the folder.`,
  ],
  TerminalHistoryError: ({ operation }) => [
    operation === "truncate"
      ? msg("Couldn't clear the terminal's output.")
      : msg("Couldn't load the terminal's earlier output."),
  ],
  TerminalSessionLookupError: () => [msg("This terminal is no longer open. Open a new one.")],
  TerminalProviderInstanceNotFoundError: ({ providerInstanceId }) => [
    msg`Couldn't open a terminal for ${{ provider: providerName(providerInstanceId) }} because it is not set up on the workstation.`,
  ],
  TerminalProviderEnvironmentError: ({ providerInstanceId }) => [
    msg`Couldn't open a terminal for ${{ provider: providerName(providerInstanceId) }}. Check its settings.`,
  ],
  TerminalNotRunningError: () => [msg("This terminal has stopped. Open a new one.")],
  TerminalWriteError: () => [
    msg("Couldn't send this to the terminal. If it happens again, open a new one."),
  ],
  TerminalResizeError: () => [msg("Couldn't resize the terminal.")],
  GitCommandError: ({ reason, detail }) =>
    reason === undefined
      ? (knownServerText(detail) ?? [msg`Git couldn't finish this: ${{ detail }}`])
      : [GIT_FAILURES[reason]],
  GitManagerError: ({ detail }) =>
    knownServerText(detail) ?? [msg`Git couldn't finish this: ${{ detail }}`],
  VcsProcessSpawnError: ({ command, cwd }) => [
    msg`Couldn't run ${{ command }} in ${{ path: cwd }}. Check that it is installed and that the folder exists.`,
  ],
  VcsProcessExitError: ({ command, detail, exitCode, failureKind }) => {
    switch (failureKind) {
      case "authentication":
        return [
          msg`${{ command }} is not signed in. Sign in from a terminal on the workstation, then try again.`,
        ];
      case "rate-limited":
        return [msg`${{ command }} reached its request limit. Try again later.`];
      case "command-failed":
        return [msg`${{ command }} stopped with an error (exit code ${{ code: exitCode }}).`];
      default:
        return [msg`${{ command }} stopped with an error: ${{ detail }}`];
    }
  },
  VcsProcessTimeoutError: ({ command }) => [
    msg`${{ command }} took too long and was stopped. Try again.`,
  ],
  VcsProcessStdinWriteError: ({ command }) => [msg`Couldn't run ${{ command }}. Try again.`],
  VcsProcessOutputReadError: ({ command }) => [msg`Couldn't run ${{ command }}. Try again.`],
  VcsProcessMissingExitCodeError: ({ command }) => [msg`Couldn't run ${{ command }}. Try again.`],
  VcsProcessOutputLimitError: ({ command }) => [
    msg`${{ command }} returned more than z3code can read.`,
  ],
  VcsRepositoryDetectionError: ({ cwd, detail }) =>
    knownServerText(detail) ?? [
      msg`Couldn't read the Git repository in ${{ path: cwd }}: ${{ detail }}`,
    ],
  VcsUnsupportedOperationError: ({ detail }) => knownServerText(detail),
  VcsCheckpointStorageError: () => [msg("Couldn't save a checkpoint of the project's files.")],
  AgentSessionImportProjectNotFoundError: () => [PROJECT_GONE],
  AgentSessionImportProjectChangedError: () => [
    msg("This project's folder changed. Look for projects again before importing conversations."),
  ],
  AgentSessionScanError: ({ operation }) => [
    operation === "read-settings"
      ? msg("Couldn't look for earlier conversations because the settings can't be read.")
      : msg("Couldn't look for earlier conversations. Try again."),
  ],
  ProjectMutationError: ({ message }) => knownServerText(message),
  ProjectSearchEntriesError: (error) => entriesFailure(error, msg("Couldn't search the files.")),
  ProjectSearchContentsError: (error) =>
    entriesFailure(error, msg("Couldn't search in the files.")),
  ProjectListEntriesError: (error) =>
    entriesFailure(
      error,
      msg("Couldn't list the files. Check that you have access to the folder."),
    ),
  ProjectReadFileError: (error) => [
    fileFailure(
      error,
      msg`Couldn't read ${{ path: error.relativePath ?? "" }}. It may have been moved or deleted.`,
    ),
  ],
  ProjectWriteFileError: (error) => [
    fileFailure(
      error,
      msg`Couldn't save ${{ path: error.relativePath ?? "" }}. Check that you have access to it.`,
    ),
  ],
  FilesystemBrowseError: ({ failure, partialPath = "", parentPath = partialPath, pathMissing }) => {
    switch (failure) {
      case "windows_path_unsupported":
        return [
          msg`${{ path: partialPath }} is a Windows path, and this workstation runs another system.`,
        ];
      case "current_project_required":
        return [msg("Enter a full path, or open a project first.")];
      default:
        return [
          pathMissing === true
            ? missingAsset(parentPath)
            : msg`Couldn't open the folder ${{ path: parentPath }}. Check that you have access to it.`,
        ];
    }
  },
  TaskFolderError: ({ detail }) => knownServerText(detail),
  WorkspaceFoldersError: ({ detail }) => knownServerText(detail),
  PersistChatAttachmentsError: ({ message }) => knownServerText(message),
  AttachmentUploadSigningKeyError: () => [msg("Couldn't prepare the upload. Try again.")],
  AssetSigningKeyLoadError: () => [msg("Couldn't prepare the file. Try again.")],
  AssetWorkspaceContextNotFoundError: () => [
    msg("Couldn't find the project or thread this file belongs to."),
  ],
  AssetWorkspaceContextResolutionError: () => [
    msg("Couldn't read the folder this file belongs to."),
  ],
  AssetWorkspaceRootNormalizationError: () => [
    msg("Couldn't read the folder this file belongs to."),
  ],
  AssetWorkspaceResolutionError: () => [msg("Couldn't read the folder this file belongs to.")],
  AssetWorkspacePathValidationError: () => [
    msg("Couldn't open this file because it is outside the project's folder."),
  ],
  AssetPreviewTypeValidationError: ({ resource }) => [
    resource._tag === "media-file" || resource._tag === "draft-workspace-file"
      ? msg("Only images, videos, audio, HTML, and PDF files can be previewed.")
      : msg("Only web pages, PDF files and images can be previewed."),
  ],
  AssetWorkspaceAssetInspectionError: () => [msg("Couldn't read this file.")],
  AssetWorkspaceAssetNotFoundError: ({ resource, checkedPath }) => [
    resource._tag === "tool-output-image"
      ? msg("Couldn't find this image. It may have been deleted.")
      : missingAsset(checkedPath),
  ],
  AssetAttachmentNotFoundError: () => [
    msg("Couldn't find the attachment. It may have been deleted."),
  ],
  EnvironmentAuthorizationError: missingPermission,
  EnvironmentScopeRequiredError: missingPermission,
  EnvironmentRequestInvalidError: ({ reason }) => [REJECTED_REQUESTS[reason]],
  EnvironmentAuthInvalidError: ({ credentialFailureReason }) => {
    const pairAgain = msg("Pair this device again.");
    switch (credentialFailureReason) {
      case "session_expired":
        return [msg("The sign-in expired."), pairAgain];
      case "session_revoked":
        return [msg("The sign-in was revoked."), pairAgain];
      default:
        return [msg("The workstation didn't accept this device's sign-in."), pairAgain];
    }
  },
  EnvironmentOperationForbiddenError: () => [
    msg("You can't revoke the access you are using right now."),
  ],
  EnvironmentResourceNotFoundError: () => [
    msg("Couldn't find this thread. It may have been deleted."),
  ],
  EnvironmentInternalError: ({ reason, detail }) => [
    WORKSTATION_FAILURES[reason],
    ...(detail === undefined ? [] : serverText(detail)),
  ],
  AuthAccessStreamError: () => [msg("Couldn't load who has access to the workstation.")],
  AuthMcpApprovalError: ({ message }) => knownServerText(message),
  PeerLinkError: ({ reason, message }) =>
    reason === "disabled"
      ? [msg("Task links are off on this workstation. Allow links in Settings → Workstations.")]
      : knownServerText(message),
  OrchestratorMcpFailure: ({ message }) => knownServerText(message),
  OrchestrationDispatchCommandError: ({ message }) => knownServerText(message),
  OrchestrationV2DispatchCommandError: ({ message }) => knownServerText(message),
  OrchestrationV2ThreadLaunchError: ({ message }) => knownServerText(message),
  OrchestrationV2CommandOutputError: ({ message }) => knownServerText(message),
  OrchestrationV2GetThreadProjectionError: () => [THREAD_FAILED],
  OrchestrationV2GetShellSnapshotError: () => [msg("Couldn't load the threads. Try again.")],
  OrchestrationV2CheckpointUnavailableError: () => [msg("This checkpoint is no longer available.")],
  OrchestrationV2ForceStopThreadError: ({ reason }) => [
    reason === "superseded"
      ? msg("A new turn started, so nothing was force stopped.")
      : msg("Couldn't force stop the agent."),
  ],
  OrchestrationV2StopWorkflowError: ({ reason }) => {
    switch (reason) {
      case "not-running":
        return [msg("This workflow is no longer running.")];
      case "unsupported":
        return [msg("This provider can't stop a workflow.")];
      case "unavailable":
      case "stop-failed":
        return [msg("Couldn't stop the workflow. Stop the turn instead.")];
    }
  },
  OrchestrationV2GetNativeChildWorkError: () => [msg("Couldn't read the subagent's work.")],
  OrchestrationV2SearchThreadError: () => [msg("Couldn't search this thread. Try again.")],
  OrchestrationSearchThreadsError: () => [msg("Couldn't search the threads. Try again.")],
  OrchestrationWorkflowFileError: workflowFailure,
  OrchestrationGetWorkflowScriptError: workflowFailure,
  BrowserBackendError: ({ operation }) => {
    switch (operation) {
      case "open":
        return [msg("Couldn't open the link in ego lite.")];
      case "pages":
        return [msg("Couldn't read the thread's pages from ego lite.")];
      default:
        return undefined;
    }
  },
  JobError: ({ message }) => knownServerText(message),
  PreviewStopLocalServerError: ({ reason }) => {
    switch (reason) {
      case "not-found":
        return [msg("This server is no longer running.")];
      case "shared-group":
        return [
          msg(
            "Couldn't stop this server on its own because it runs together with z3code, an agent or a terminal.",
          ),
        ];
      case "unsupported":
        return [msg("This workstation's system doesn't support stopping servers from here.")];
      case "signal-failed":
        return [msg("Couldn't stop the server. Try stopping it from a terminal.")];
    }
  },
  TextGenerationError: ({ detail }) =>
    knownServerText(detail) ?? [msg`Couldn't generate the text: ${{ detail }}`],
  TextGeneratorError: ({ detail }) => knownServerText(detail),
  TranslateReasoningError: ({ detail }) => knownServerText(detail),
  ProviderSetupError: ({ detail }) => knownServerText(detail),
  AgentToolsListError: ({ message }) => knownServerText(message),
  AcpRegistryOperationError: ({ reason }) => {
    switch (reason) {
      case "session_list_unsupported":
        return [msg("This agent can't list its conversations.")];
      case "session_resume_unsupported":
        return [msg("This agent can't continue an earlier conversation.")];
      case "session_delete_unsupported":
        return [msg("This agent can't delete its conversations.")];
      case "project_not_found":
        return [PROJECT_GONE];
      case "instance_not_found":
        return [msg("Couldn't find this provider. It may have been removed.")];
      default:
        return undefined;
    }
  },
  KeybindingsConfigParseError: ({ configPath, detail }) => {
    switch (detail) {
      case "Not enough room to save this shortcut and its inherited shortcuts.":
        return [msg("Couldn't save this shortcut because there are too many. Remove some first.")];
      case "expected JSON array":
        return [
          msg`Couldn't read the keyboard shortcuts because ${{ path: configPath }} is not a valid list. Fix the file, then try again.`,
        ];
      case "failed to access keybindings config":
      case "failed to read keybindings config":
        return [msg`Couldn't read the keyboard shortcuts in ${{ path: configPath }}.`];
      default:
        return [
          msg`Couldn't save the keyboard shortcuts in ${{ path: configPath }}. Check that you have access to it.`,
        ];
    }
  },
  ServerSettingsError: ({ operation, settingsPath, providerInstanceId = "" }) => {
    switch (operation) {
      case "create-provider-instance":
        return [
          msg`Couldn't add the provider ${{ provider: providerInstanceId }} because the name is taken. Choose another one.`,
        ];
      case "read-provider-history":
        return [msg("Couldn't check which threads use this provider. Try again.")];
      case "read-project-settings":
        return [msg("Couldn't read the project's settings.")];
      case "normalize":
        return [msg("Couldn't save these settings because one of them is not valid.")];
      case "check-exists":
      case "read-file":
        return [msg`Couldn't read the settings in ${{ path: settingsPath }}.`];
      case "write-file":
      case "prepare-directory":
        return [
          msg`Couldn't save the settings in ${{ path: settingsPath }}. Check that you have access to it.`,
        ];
    }
  },
  InstructionsError: ({ reason, message }) => {
    switch (reason) {
      case "unknown-project":
        return [PROJECT_GONE];
      case "unknown-file":
        return [msg("Couldn't find this file among the ones your agents read. Reload the list.")];
      case "not-editable":
        return [
          msg(
            "Couldn't save because the file is really somewhere outside its agent's folder. Edit it there.",
          ),
        ];
      case "changed":
        return [msg("The file changed on disk after you opened it.")];
      case "no-previous":
        return [msg("There is no earlier version of this file to go back to.")];
      case "cannot-include":
        return [
          message === "Choose a project to share a project file."
            ? msg("Choose a project first to share a project's file.")
            : msg("This agent can't include another file."),
        ];
      case "io":
        return knownServerText(message);
    }
  },
  ScheduledTaskError: ({ message }) => knownServerText(message),
  TasksError: ({ reason, message }) => {
    switch (reason) {
      case "off":
        return [msg("This project has no tasks.")];
      case "project-not-found":
        return [PROJECT_GONE];
      case "task-not-ready":
        return [msg("This task is not ready to assign.")];
      case "claim-rejected":
        return [msg("Someone else took this task, or it is closed.")];
      case "no-assignment":
        return [msg("This thread has no assigned task.")];
      case "not-finished":
        return [msg("This thread's task is not waiting to be closed or released.")];
      case "actor-empty":
        return [
          msg(
            "Couldn't assign the task because the name for its agent is empty. Check the task settings.",
          ),
        ];
      case "launch-failed":
        return (
          knownServerText(message) ?? [msg("Couldn't start a thread for this task."), TRY_AGAIN]
        );
      case "command-failed":
        return [msg`Couldn't read or change the tasks: ${{ detail: message }}`];
    }
  },
  UsageReadError: ({ reason }) => [
    reason === "scanFailed"
      ? msg("Couldn't read the usage. Try again.")
      : msg("Choose a start that is before the end."),
  ],
  TurnMetersReadError: ({ scope }) => [
    scope === "thread"
      ? msg("Couldn't read this thread's usage.")
      : msg("Couldn't read the daily usage."),
  ],
  DatabaseReclaimError: ({ reason }) => knownServerText(reason),
  RemoteBackendUrlMissingError: () => [msg("Enter the address of the workstation.")],
  RemoteBackendUrlInvalidError: () => [msg("The workstation URL is invalid.")],
  RemotePairingUrlInvalidError: () => [msg("The pairing link is invalid.")],
  RemotePairingTokenMissingError: () => [
    msg("The pairing link has no code in it. Copy the whole link again."),
  ],
  RemotePairingCodeMissingError: () => [msg("Enter a pairing code.")],
};

export function contractErrorText(error: Error): MarkedText | undefined {
  if (!("_tag" in error) || typeof error._tag !== "string") return undefined;
  if (!Object.hasOwn(CONTRACT_ERROR_TEXT, error._tag)) return undefined;
  const text = CONTRACT_ERROR_TEXT[error._tag as ContractError["_tag"]] as (
    error: Error,
  ) => MarkedText | undefined;
  return text(error);
}
