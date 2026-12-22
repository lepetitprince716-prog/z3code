/**
 * What a person reads for an error from `@t3tools/contracts`. Its `message` stays as the server
 * wrote it, for logs and other clients; this table says the same in the interface's language.
 */
import {
  EDITORS,
  PROVIDER_DISPLAY_NAMES,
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
  type GitCommandFailureReason,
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
  type ProviderDriverKind,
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
import { msg } from "gt-i18n";

import type { Marked, MarkedText } from "./translatable.ts";

const TRY_AGAIN = msg("Try again.");
const CHOOSE_TEXT_MODEL = msg("Choose another text generation model in Settings → Providers.");
const LINK_AGAIN = msg("Link it again with a new pairing code from there.");
const PROJECT_GONE = msg("Couldn't find this project. It may have been removed.");
const LAYOUT_COMMAND = msg("Couldn't prepare the worktree with this project's own command.");

const DATABASE_BUSY = msg(
  "The workstation's database is busy. Wait a moment, then try again. If it stays busy, check whether another z3code is using the same data folder.",
);
const DATABASE_DAMAGED = msg(
  "The workstation's database looks damaged. Keep a copy of its data folder before you restore a backup.",
);

const DATABASE_FAILURES: Readonly<Record<string, string>> = {
  BUSY: DATABASE_BUSY,
  LOCKED: DATABASE_BUSY,
  READONLY: msg(
    "Couldn't save because the workstation's database is read-only. Check that its data folder can be written to, then try again.",
  ),
  IOERR: msg(
    "Couldn't read or write the workstation's database. Check its free disk space and disk health, then try again.",
  ),
  CORRUPT: DATABASE_DAMAGED,
  NOTADB: DATABASE_DAMAGED,
  FULL: msg(
    "Couldn't save because the workstation's disk is full. Free some space, then try again.",
  ),
  CANTOPEN: msg(
    "Couldn't open the workstation's database. Check its free disk space and that its data folder can be written to, then try again.",
  ),
};

/** Sentences the server sends as an error's text, by what it sends. */
const SERVER_SENTENCES: Readonly<Record<string, string>> = {
  "Git command exited with a non-zero status.": msg(
    "Git couldn't finish this. Try the same in a terminal to see what Git says.",
  ),
  "Git command timed out.": msg("Git took too long and was stopped. Try again."),
  "Failed to spawn Git process.": msg(
    "Couldn't start Git. Check that it is installed on the workstation and that the project's folder still exists.",
  ),
  "Failed to detect a VCS repository for this Git workflow.": msg(
    "Couldn't find a Git repository in this folder.",
  ),
  "Failed to detect a VCS repository for this Git command.": msg(
    "Couldn't find a Git repository in this folder.",
  ),
  "Failed to resolve the VCS driver for this Git command.": msg(
    "Couldn't find a Git repository in this folder.",
  ),
  "Git index is locked. Status will resume when the index lock is removed.": msg(
    "Another Git process is using this repository. Its status comes back when that process finishes.",
  ),
  "Your local changes would be overwritten by switching branches. Commit, stash, or discard them, then switch again.":
    msg(
      "Your local changes would be overwritten by switching branches. Commit, stash, or discard them, then switch again.",
    ),
  "No git remote is configured for this repository.": msg("This repository has no remote."),
  "Ref names cannot start with '-'.": msg("A branch name can't start with “-”."),
  "git checkout failed": msg("Couldn't switch branch."),
  "git worktree add failed": msg("Couldn't create the worktree."),
  "git worktree add failed: the post-checkout hook failed": msg(
    "Couldn't create the worktree because the repository's post-checkout hook failed.",
  ),
  "git worktree remove failed": msg("Couldn't remove the worktree."),
  "git worktree prune failed": msg("Couldn't clean up old worktrees."),
  "git branch delete failed": msg("Couldn't delete the branch."),
  "git branch create failed": msg("Couldn't create the branch."),
  "git init failed": msg("Couldn't create the Git repository."),
  "Git status failed.": msg("Couldn't read the repository's status."),
  "Git branch lookup failed.": msg("Couldn't read the current branch."),
  "Git ref snapshot enumeration failed.": msg("Couldn't read the branches."),
  "The workspace directory is ignored by its Git repository.": msg(
    "The Git repository around this folder ignores it.",
  ),
  "Git reports that this directory is outside its work tree. Check core.worktree and the GIT_WORK_TREE environment variable.":
    msg(
      "Git says this folder is outside its work tree. Check core.worktree and the GIT_WORK_TREE environment variable.",
    ),
  "Could not create the worktree folder.": msg("Couldn't create the worktree's folder."),
  "Could not create the worktrees.": msg("Couldn't create the worktrees."),
  "Could not restore the worktrees.": msg("Couldn't restore the worktrees."),
  "Could not list branches.": msg("Couldn't read the branches."),
  "Could not read the project.": msg("Couldn't read the project."),
  "Could not read the thread.": msg("Couldn't read the thread."),
  "Could not prepare the folder.": msg("Couldn't prepare the folder."),
  "Could not read task folders.": msg("Couldn't read the worktrees."),
  "Could not read the worktree layout command approvals.": msg(
    "Couldn't read which worktree commands are approved.",
  ),
  "The worktree location must be an absolute folder on this machine, not a drive root. Change it in Settings → Worktrees.":
    msg(
      "The worktree location must be a full path on the workstation, not a drive root. Change it in Settings → Worktrees.",
    ),
  "This thread does not work in a worktree.": msg("This thread does not work in a worktree."),
  "Failed to read project.": msg("Couldn't read the project."),
  "Failed to mutate project.": msg("Couldn't change the project. Try again."),
  "Failed to create the project.": msg("Couldn't create the project."),
  "Could not create the project.": msg("Couldn't create the project."),
  "Failed to create the project folder.": msg("Couldn't create the project's folder."),
  "Git isn't installed on this machine. Install Git to create a project.": msg(
    "Git isn't installed on the workstation. Install Git to create a project.",
  ),
  "Failed to create the folder for threads without a project.": msg(
    "Couldn't create the folder for threads without a project.",
  ),
  "Failed to create the project for threads without a project.": msg(
    "Couldn't prepare the place for threads without a project.",
  ),
  "Threads without a project are not available on this environment.": msg(
    "Threads without a project are not available on this workstation.",
  ),
  "The project's own folder is always part of it; track other folders.": msg(
    "The project's own folder is always part of it. Add another folder.",
  ),
  "The project directory is available. Reopen the thread and try again.": msg(
    "The project's folder is back. Open the thread again and retry.",
  ),
  "Could not change the project folder.": msg("Couldn't change the project's folder."),
  "The destination project is unavailable.": msg("The project you chose is no longer available."),
  "Enter an absolute path on the thread's machine.": msg(
    "Enter a full path on the thread's workstation.",
  ),
  "Could not create a No project folder.": msg(
    "Couldn't create the folder for threads without a project.",
  ),
  "Thread not found.": msg("Couldn't find this thread."),
  "Thread is unavailable.": msg("This thread is no longer available."),
  "This thread cannot change workspace.": msg("This thread can't move to another folder."),
  "Finish or stop the thread's current work before moving it.": msg(
    "Finish or stop the thread's current work before moving it.",
  ),
  "This thread is still saving a checkpoint. Try again after it finishes.": msg(
    "This thread is still saving a checkpoint. Try again after it finishes.",
  ),
  "Only a No project thread with its own folder can become a project.": msg(
    "Only a thread without a project that has its own folder can become a project.",
  ),
  "Failed to dispatch orchestration V2 command": msg("Couldn't do that. Try again."),
  "Failed to launch thread": msg("Couldn't start the thread. Try again."),
  "The z3code server could not complete this database request. Retry once; if it still fails, check the server logs for the database error.":
    msg("The workstation's database couldn't complete this. Try again."),
  "Answer each question before sending.": msg("Answer each question before sending."),
  "Enter an answer before sending.": msg("Enter an answer before sending."),
  "This question has already been answered.": msg("This question has already been answered."),
  "This question needs an answer. Answer it or stop the turn.": msg(
    "This question needs an answer. Answer it or stop the turn.",
  ),
  "The question for this request was not found.": msg("This question is no longer open."),
  "The current turn is not running yet. Try again once it is.": msg(
    "The current turn is not running yet. Try again once it is.",
  ),
  "The provider for this project is disabled.": msg(
    "This project's provider is off. Turn it on or choose another one.",
  ),
  "The thread group changed. Review its membership and try again.": msg(
    "The thread group changed. Check which threads are in it, then try again.",
  ),
  "The thread is settled. Un-settle it to resume at the reset.": msg(
    "The thread is settled. Un-settle it to resume at the reset.",
  ),
  "The reset time has passed. Retry the thread manually.": msg(
    "The reset time has passed. Continue the thread yourself.",
  ),
  "Retry worktree setup or choose a workspace before resuming the queue.": msg(
    "Set up the worktree again or choose a folder before resuming the queue.",
  ),
  "Continue the limited thread before resuming its queue.": msg(
    "Continue the thread that hit its limit before resuming its queue.",
  ),
  "MCP servers can change once the thread's current work finishes.": msg(
    "MCP servers can change once the thread's current work finishes.",
  ),
  "Claude goals cannot be paused or resumed. Send /goal clear to remove the goal.": msg(
    "Claude goals can't be paused or resumed. Send /goal clear to remove the goal.",
  ),
  "No such command.": msg("This command's output is no longer available."),
  "Lost the thread's event stream.": msg("Lost the connection to this command's output."),
  "Failed to read command output.": msg("Couldn't read the command's output."),
  "Images can total up to 80 MiB per message or question response. Use smaller images or send fewer at once.":
    msg(
      "Images can total up to 80 MiB per message or answer. Use smaller images or send fewer at once.",
    ),
  "Could not allocate an attachment identifier.": msg("Couldn't save the attachment. Try again."),
  "No text generation provider is available. Enable a provider that can generate text in Settings → Providers.":
    msg("No provider can generate text yet. Turn one on in Settings → Providers."),
  "Could not read fallback model settings.": msg("Couldn't read the text generation settings."),
  "This is not a thinking block.": msg("Couldn't translate this. It isn't a thinking block."),
  "Couldn't read this environment's settings.": msg("Couldn't read the workstation's settings."),
  "Couldn't read this thinking block.": msg("Couldn't read this thinking block."),
  "Thinking translation is off. Turn it on in Settings → Threads.": msg(
    "Thinking translation is off. Turn it on in Settings → Threads.",
  ),
  "Thinking translation needs a text endpoint. Choose one as the text generation model in Settings → Threads.":
    msg(
      "Thinking translation needs a text endpoint. Choose one as the text generation model in Settings → Threads.",
    ),
  "Schedule task not found.": msg("Couldn't find this scheduled task. It may have been deleted."),
  "Schedule task was deleted or replaced.": msg(
    "Couldn't find this scheduled task. It may have been deleted.",
  ),
  "Schedule task is already running.": msg("This scheduled task is already running."),
  "The run time has passed. Pick a time in the future.": msg(
    "That time has passed. Pick a time in the future.",
  ),
  "Could not load schedule task.": msg("Couldn't load the scheduled task."),
  "Could not decode schedule task row.": msg("Couldn't read a saved scheduled task."),
  "Could not list schedule tasks.": msg("Couldn't load the scheduled tasks."),
  "Could not save schedule task.": msg("Couldn't save the scheduled task. Try again."),
  "Could not update schedule task.": msg("Couldn't save the scheduled task. Try again."),
  "Could not generate schedule task id.": msg("Couldn't save the scheduled task. Try again."),
  "Could not delete schedule task.": msg("Couldn't delete the scheduled task. Try again."),
  "Could not run schedule task.": msg("Couldn't run the scheduled task."),
  "Could not mark schedule task as running.": msg("Couldn't run the scheduled task."),
  "Could not read the destination thread.": msg("Couldn't read the thread this task writes to."),
  "That thread no longer exists.": msg("That thread no longer exists. Pick another one."),
  "That thread is archived. Unarchive it or pick another destination.": msg(
    "That thread is archived. Unarchive it or pick another one.",
  ),
  "That thread belongs to a different project.": msg(
    "That thread belongs to a different project. Pick another one.",
  ),
  "Webhook tasks run when their URL receives a request.": msg(
    "Webhook tasks run when their URL receives a request.",
  ),
  "Only webhook tasks have a URL token.": msg("Only webhook tasks have a URL to change."),
  "A webhook signature check needs a signing key environment variable.": msg(
    "Checking the webhook's signature needs the name of the environment variable that holds its key.",
  ),
  "Could not generate webhook token.": msg("Couldn't create the webhook's URL. Try again."),
  "Could not rotate webhook token.": msg("Couldn't change the webhook's URL. Try again."),
  "Could not list webhook deliveries.": msg("Couldn't load the webhook's requests."),
  "Could not load webhook delivery.": msg("Couldn't load this webhook request."),
  "Webhook delivery not found.": msg("Couldn't find this webhook request. It may be too old."),
  "Linked environments could not be read or saved here. The server log has details.": msg(
    "Couldn't read or save the linked workstations. Try again.",
  ),
  "That address is not an http or https address.": msg(
    "Enter an address that starts with http:// or https://.",
  ),
  "The peer did not approve the link. Check the pairing code and try again.": msg(
    "The other workstation did not approve the link. Check the pairing code and try again.",
  ),
  "This workstation does not support key-bound links.": msg(
    "The other workstation runs a z3code version that can't be linked. Update it, then try again.",
  ),
  "That address is this environment.": msg("That address is this workstation itself."),
  "The peer refused to register this environment.": msg("The other workstation refused the link."),
  "The peer refused the sign-in.": msg("The other workstation refused the link."),
  'Task links are off on that workstation. Allow links in Settings → Workstations, or set "linkedEnvironmentsEnabled": true in the server settings.':
    msg("Task links are off on that workstation. Allow links there in Settings → Workstations."),
  "Could not record the handoff card.": msg("Couldn't save your answer to the handoff. Try again."),
  "This thread has no matching handoff card.": msg("Couldn't find this handoff in the thread."),
  "The handoff has ended.": msg("This handoff has ended."),
  "This sign-in link names an unknown app. Start the sign-in again from it.": msg(
    "This sign-in link is from an app this workstation doesn't know. Start the sign-in again from the app.",
  ),
  "This sign-in link sends you to an address the app did not register.": msg(
    "This sign-in link leads to an address the app did not register, so it was stopped.",
  ),
  "The code could not be checked. Try again.": msg("Couldn't check the code. Try again."),
  "Your session cannot approve this request. Enter a pairing code instead.": msg(
    "Your sign-in here can't approve this. Enter a pairing code instead.",
  ),
  "The authorization code is invalid or expired.": msg(
    "The sign-in took too long or was already used. Start it again.",
  ),
  "Could not read the server settings.": msg("Couldn't read the workstation's settings."),
  "Could not keep the previous version.": msg(
    "Couldn't keep the earlier version, so nothing was saved.",
  ),
  "Could not read the previous version.": msg("Couldn't read the earlier version."),
  "Could not record the accepted style.": msg("Couldn't save this choice. Try again."),
  "Couldn't start the job.": msg("Couldn't start the job."),
  "The job started but could not be recorded.": msg("The job started but couldn't be recorded."),
  "Couldn't record the stop.": msg("Couldn't record that the job stopped."),
  "Couldn't read the job's process, so nothing was stopped. Try again.": msg(
    "Couldn't find the job's process, so nothing was stopped. Try again.",
  ),
};

/** Sentences the server builds around a name or a path. */
const SERVER_PATTERNS: ReadonlyArray<
  readonly [RegExp, (...values: ReadonlyArray<string>) => MarkedText]
> = [
  [
    /^'(.+)' is still working in this checkout\./,
    (thread = "") => [
      msg`“${{ thread }}” is still working in this checkout. Wait for it to finish, or use a worktree for a separate branch.`,
    ],
  ],
  [
    /^'(.+)' and '(.+)' are still working in this checkout\./,
    (first = "", second = "") => [
      msg`“${{ first }}” and “${{ second }}” are still working in this checkout. Wait for them to finish, or use a worktree for a separate branch.`,
    ],
  ],
  [
    /^'(.+)', '(.+)' and (\d+) more are still working in this checkout\./,
    (first = "", second = "", count = "") => [
      msg`“${{ first }}”, “${{ second }}” and ${{ count }} more are still working in this checkout. Wait for them to finish, or use a worktree for a separate branch.`,
    ],
  ],
  [
    /^Base ref "(.+)" does not resolve to a commit in project "(.+)" \(.+\)\.$/,
    (branch = "", project = "") => [
      msg`Couldn't find the branch or commit “${{ branch }}” in ${{ project }}. Choose another one.`,
    ],
  ],
  [
    /^Branch "(.+)" already exists in project "(.+)"\.$/,
    (branch = "", project = "") => [
      msg`The branch “${{ branch }}” already exists in ${{ project }}. Choose another name.`,
    ],
  ],
  [
    /^Branch "(.+)" cannot be created in project ".+": branch "(.+)" exists\.$/,
    (branch = "", existing = "") => [
      msg`Couldn't create the branch “${{ branch }}” because “${{ existing }}” already exists. Choose another name.`,
    ],
  ],
  [
    /^Project "(.+)" \(.+\) is not a Git repository\.$/,
    (project = "") => [msg`${{ project }} is not a Git repository, so it can't get a worktree.`],
  ],
  [
    /^Git cannot use the repository of project "(.+)" \(.+\), so it cannot get a worktree\./,
    (project = "") => [
      msg`Git can't use the repository of ${{ project }}, so it can't get a worktree. Check the repository's Git configuration, such as core.worktree.`,
    ],
  ],
  [
    /^Could not compare (.+) with (.+)\.$/,
    (branch = "", upstream = "") => [msg`Couldn't compare ${{ branch }} with ${{ upstream }}.`],
  ],
  [
    /^z3code\.json names the sparse-checkout pattern file "(.+)", which is not a file in (.+)\.$/,
    (path = "", branch = "") => [
      msg`Couldn't find ${{ path }} on ${{ branch }}. z3code.json names it as the list of files to check out.`,
    ],
  ],
  [
    /^Cannot create a worktree from "(.+)" because it is not tracked by the Git repository at "(.+)" that contains it\./,
    (path = "", repository = "") => [
      msg`Couldn't create a worktree from ${{ path }} because the repository at ${{ repository }} doesn't track it. Add that repository as the project instead.`,
    ],
  ],
  [
    /^The worktree location "(.+)" must be an absolute folder on this machine, not a drive root\./,
    (path = "") => [
      msg`The worktree location ${{ path }} must be a full path on the workstation, not a drive root. Change it in Settings → Worktrees.`,
    ],
  ],
  [
    /^No supported VCS repository was detected at (.+)\.$/,
    (path = "") => [msg`Couldn't find a Git repository in ${{ path }}.`],
  ],
  [
    /^No \S+ repository was detected at (.+)\.$/,
    (path = "") => [msg`Couldn't find a Git repository in ${{ path }}.`],
  ],
  [
    /^This project lays out its worktrees with its own command \(worktreeLayout in z3code\.json\), which nobody has approved/,
    () => [
      LAYOUT_COMMAND,
      msg("Nobody has approved its current text. Approve it in the project's settings."),
    ],
  ],
  [
    /^This project lays out its worktrees with its own command \(worktreeLayout in z3code\.json\), which this request is not permitted to run\.$/,
    () => [LAYOUT_COMMAND, msg("This connection isn't allowed to run it.")],
  ],
  [
    /^This project lays out its worktrees with its own command \(worktreeLayout in z3code\.json\), which changed while/,
    () => [LAYOUT_COMMAND, msg("It changed in the meantime. Try again.")],
  ],
  [
    /^The project's worktree layout command left no folder at (.+)\.$/,
    (path = "") => [LAYOUT_COMMAND, msg`It left no folder at ${{ path }}.`],
  ],
  [
    /^No branch name based on "(.+)" is free in every repository\.$/,
    (branch = "") => [
      msg`Every branch name based on “${{ branch }}” is taken in one of the repositories. Choose another name.`,
    ],
  ],
  [
    /^"(.+)" is not a Git repository(?:, so it cannot get a worktree)?\.$/,
    (path = "") => [msg`${{ path }} is not a Git repository, so it can't get a worktree.`],
  ],
  [
    /^"(.+)" is not a tracked folder of (?:the project|project ".+")\.$/,
    (path = "") => [msg`${{ path }} is not one of the project's folders.`],
  ],
  [
    /^(.+) already has a worktree in this thread\.$/,
    (repository = "") => [msg`${{ repository }} already has a worktree in this thread.`],
  ],
  [
    /^(.+) is a submodule, so it comes with its repository\.$/,
    (repository = "") => [msg`${{ repository }} is a submodule, so it comes with its repository.`],
  ],
  [
    /^(.+) lies outside the folders this thread's worktree was laid out for\./,
    (repository = "") => [
      msg`${{ repository }} is outside the folders this thread's worktree covers. Start a new worktree thread to include it.`,
    ],
  ],
  [
    /^(.+) already holds files, so no worktree can go there\.$/,
    (path = "") => [msg`${{ path }} already holds files, so no worktree can go there.`],
  ],
  [/^Kept (.+)\.$/, (paths = "") => [msg`Not everything was removed. Still there: ${{ paths }}`]],
  [/^Project \S+ was not found\.$/, () => [PROJECT_GONE]],
  [
    /^Project \S+ is not empty\.$/,
    () => [msg("This project still has threads. Delete them first.")],
  ],
  [
    /^(.+) holds a repository's worktrees but is not a checkout itself\./,
    (path = "") => [
      msg`${{ path }} holds a repository's worktrees but isn't a checkout itself. Add one of its worktrees as the project instead.`,
    ],
  ],
  [
    /^(.+) is inside WSL\. Add it to the WSL backend instead of the Windows one\.$/,
    (path = "") => [msg`${{ path }} is inside WSL. Add it to the z3code that runs in WSL instead.`],
  ],
  [
    /^Could not check the project directory: (.+)$/,
    (path = "") => [msg`Couldn't read the project's folder ${{ path }}.`],
  ],
  [
    /^Tracked folder '(.+)' must be an absolute path\.$/,
    (path = "") => [msg`${{ path }} must be a full path.`],
  ],
  [
    /^Tracked folder '(.+)' contains the project's own folder\.$/,
    (path = "") => [msg`${{ path }} contains the project's own folder. Add another folder.`],
  ],
  [
    /^Tracked folder '(.+)' is listed twice\.$/,
    (path = "") => [msg`${{ path }} is already in the list.`],
  ],
  [
    /^'(.+)' is not a folder on this machine\.$/,
    (path = "") => [msg`Couldn't find the folder ${{ path }} on the workstation.`],
  ],
  [
    /^A project tracks at most (\d+) added folders;/,
    (count = "") => [msg`A project can have at most ${{ count }} added folders.`],
  ],
  [
    /^The destination directory is unavailable: (.+)$/,
    (path = "") => [msg`Couldn't open the folder ${{ path }}. Check that it exists.`],
  ],
  [
    /^Could not check the thread's folder: (.+)$/,
    (path = "") => [msg`Couldn't read the thread's folder ${{ path }}.`],
  ],
  [
    /^Threads without a project are off because the z3code home (.+) is inside the Git repository (.+)\. If that/,
    (home = "", repository = "") => [
      msg`Threads without a project are off because z3code's data folder ${{ home }} is inside the Git repository ${{ repository }}. Move the data folder out of it with Z3CODE_HOME, then restart z3code.`,
    ],
  ],
  [
    /^"(.+)" is still working(?: in this project)?\. Finish or stop it first\.$/,
    (thread = "") => [msg`“${{ thread }}” is still working. Finish or stop it first.`],
  ],
  [
    /^"(.+)" is still saving a checkpoint\. Try again after it finishes\.$/,
    (thread = "") => [
      msg`“${{ thread }}” is still saving a checkpoint. Try again after it finishes.`,
    ],
  ],
  [
    /^Could not move "(.+)"\. Try again\.$/,
    (thread = "") => [msg`Couldn't move “${{ thread }}”. Try again.`],
  ],
  [/^Could not read "(.+)"\.$/, (thread = "") => [msg`Couldn't read the thread “${{ thread }}”.`]],
  [
    /^The z3code server .+\(SQLITE_(BUSY|LOCKED|READONLY|IOERR|CORRUPT|FULL|CANTOPEN|NOTADB)\)/,
    (code = "") => [DATABASE_FAILURES[code]!],
  ],
  [
    /^Provider instance "?(\S+?)"? is disabled for /,
    (provider = "") => [
      msg`${{ provider: providerName(provider) }} is off for this project. Turn it on or choose another provider.`,
    ],
  ],
  [
    /^Thread \S+ is still preparing its worktree\./,
    () => [msg("This thread is still preparing its worktree. Send the message once that is done.")],
  ],
  [
    /^Thread \S+ has running delegated tasks\./,
    () => [
      msg(
        "This thread still has tasks running elsewhere. Wait for them or cancel them before archiving.",
      ),
    ],
  ],
  [
    /^Thread \S+ has an active turn\. Stop the current turn to switch worktrees\.$/,
    () => [msg("This thread is working. Stop the current turn to switch worktrees.")],
  ],
  [
    /^Thread \S+ has a pending approval and cannot be snoozed\.$/,
    () => [msg("This thread is waiting for your approval, so it can't be snoozed.")],
  ],
  [
    /^Thread \S+ has a queued run and cannot be snoozed\.$/,
    () => [msg("This thread has a queued message, so it can't be snoozed.")],
  ],
  [
    /^Thread \S+ snooze wake time \S+ is not in the future\.$/,
    () => [msg("That time has passed. Pick a time in the future.")],
  ],
  [/^Thread \S+ is archived\.$/, () => [msg("This thread is archived. Unarchive it first.")]],
  [/^Thread \S+ (?:is|was) deleted\.$/, () => [msg("This thread was deleted.")]],
  [
    /^Thread \S+ already has pending context from another side chat or fork\./,
    () => [
      msg(
        "The other thread already has something waiting from a side chat or fork. Send a message there first.",
      ),
    ],
  ],
  [
    /^(?:Queued run|Queue target|Run) \S+ is not queued\.$/,
    () => [msg("This message is no longer in the queue.")],
  ],
  [
    /^Checkpoint \S+ (?:was not found\.|is \S+ and cannot be restored\.)$/,
    () => [msg("This checkpoint is no longer available.")],
  ],
  [
    /^Message exceeds ([\d,]+) characters after expanding quotes \(it has ([\d,]+)\)\./,
    (limit = "", length = "") => [
      msg`This message has ${{ length }} characters with its quotes. The limit is ${{ limit }}. Shorten it and try again.`,
    ],
  ],
  [
    /^(.+) cannot queue messages behind an active run\.$/,
    (provider = "") => [msg`${{ provider }} can't queue messages while it is working.`],
  ],
  [
    /^(.+) cannot redirect an active run\. Stop it first, then send the message\.$/,
    (provider = "") => [
      msg`${{ provider }} can't take a message while it is working. Stop it first, then send the message.`,
    ],
  ],
  [
    /^(.+) cannot stop a run once it has started\.$/,
    (provider = "") => [msg`${{ provider }} can't be stopped once it has started.`],
  ],
  [
    /^(.+) cannot fork (?:this thread natively|from an earlier point in this thread)\.$/,
    (provider = "") => [msg`${{ provider }} can't fork this thread from here.`],
  ],
  [
    /^(.+) cannot rewind its conversation, so this checkpoint cannot be restored on this thread\.$/,
    (provider = "") => [
      msg`${{ provider }} can't rewind its conversation, so this checkpoint can't be restored.`,
    ],
  ],
  [
    /^(.+) did not report its rewound conversation state, so the checkpoint was not restored\.$/,
    (provider = "") => [
      msg`${{ provider }} did not confirm that it rewound the conversation, so the checkpoint was not restored.`,
    ],
  ],
  [
    /^You can attach up to (\d+) files per message or question response\.$/,
    (count = "") => [msg`You can attach up to ${{ count }} files per message or answer.`],
  ],
  [
    /^Attachment '(.+)' cannot be sent: /,
    (name = "") => [msg`Couldn't send ${{ name }}. Attach it again.`],
  ],
  [
    /^Failed to claim attachment '(.+)' for this thread\.$/,
    (name = "") => [msg`Couldn't send ${{ name }}. Attach it again.`],
  ],
  [
    /^Attachment (.+) (?:has an invalid image payload|is not valid base64|size does not match its payload)\.$/,
    (name = "") => [msg`Couldn't read ${{ name }}. Attach it again.`],
  ],
  [
    /^Could not persist attachment (.+)\.$/,
    (name = "") => [msg`Couldn't save ${{ name }} on the workstation.`],
  ],
  [/^Couldn't read thread \S+\.$/, () => [msg("Couldn't read the thread.")]],
  [
    /^(.+) is off\. Turn it on in Settings → Providers\.$/,
    (provider = "") => [msg`${{ provider }} is off. Turn it on in Settings → Providers.`],
  ],
  [
    /^(.+?)(?: CLI)? (?:request|text generation) timed out\.$/,
    (provider = "") => [msg`${{ provider }} took too long to answer. Try again.`],
  ],
  [
    /^(.+?)(?: CLI)? returned (?:invalid structured output|unexpected output format|empty output|empty text generation output)\.$/,
    (provider = "") => [msg`${{ provider }} answered in a form z3code can't read. Try again.`],
  ],
  [
    /^(.+) is required but not available on PATH\.$/,
    (program = "") => [
      msg`Couldn't find ${{ program }} on the workstation. Install it or choose another model.`,
    ],
  ],
  [
    /^(?:This provider cannot generate text without|Claude Code starts this machine's managed MCP servers in every run)/,
    () => [msg("This provider can't generate text without its MCP servers."), CHOOSE_TEXT_MODEL],
  ],
  [
    /^No provider instance registered for id '.+'\.$/,
    () => [msg("The provider chosen for text generation is gone."), CHOOSE_TEXT_MODEL],
  ],
  [
    /^(.+) CLI command failed with code (\d+)\.$/,
    (provider = "", code = "") => [
      msg`${{ provider }} stopped with an error (exit code ${{ code }}).`,
    ],
  ],
  [
    /^(.+) CLI command failed: ([\s\S]+)$/,
    (provider = "", detail = "") => [msg`${{ provider }} stopped with an error: ${{ detail }}`],
  ],
  [
    /^This environment could not reach (.+?): ([\s\S]+)$/,
    (workstation = "", reasons = "") => [
      msg`Couldn't reach ${{ workstation }} from this workstation.`,
      ...serverText(reasons),
    ],
  ],
  [
    /^(\S+) presented a certificate this machine rejected \((\S+)\)\.$/,
    (address = "", code = "") => [
      msg`The workstation doesn't trust the certificate of ${{ address }} (${{ code }}).`,
    ],
  ],
  [
    /^(\S+) did not answer within (\d+) seconds\.$/,
    (address = "", seconds = "") => [
      msg`${{ address }} did not answer within ${{ seconds }} seconds.`,
    ],
  ],
  [
    /^(\S+) did not answer \((\S+)\)\.$/,
    (address = "", code = "") => [msg`${{ address }} did not answer (${{ code }}).`],
  ],
  [/^(\S+) did not answer\.$/, (address = "") => [msg`${{ address }} did not answer.`]],
  [
    /^(\S+) answered, but not as a z3code environment this version understands\.$/,
    (address = "") => [
      msg`Something answered at ${{ address }}, but it isn't a z3code this version can talk to.`,
    ],
  ],
  [
    /^(\S+) answered (?:the sign-in with an address this version cannot read|in a shape this version does not understand)\./,
    (address = "") => [
      msg`Couldn't understand the answer from ${{ address }}. Update z3code on both workstations.`,
    ],
  ],
  [
    /^(\S+) stopped answering while linking\.$/,
    (address = "") => [msg`${{ address }} stopped answering while linking. Try again.`],
  ],
  [
    /^(\S+) is this machine, not (.+)\.$/,
    (address = "", workstation = "") => [
      msg`${{ address }} is this workstation, not ${{ workstation }}.`,
    ],
  ],
  [
    /^(\S+) answered as another environment, (.+)\.$/,
    (address = "", workstation = "") => [
      msg`${{ address }} belongs to another workstation, ${{ workstation }}.`,
    ],
  ],
  [
    /^\S+ answers as (.+), which is already linked at another address\./,
    (workstation = "") => [
      msg`${{ workstation }} is already linked at another address. If it moved, forget that link first.`,
    ],
  ],
  [
    /^(.+) runs a z3code version that cannot keep a linked agent's limits\./,
    (workstation = "") => [
      msg`${{ workstation }} runs a z3code version that can't be linked safely. Update it, then link again.`,
    ],
  ],
  [
    /^This environment is not linked to \S+\./,
    () => [msg("This workstation is not linked to that one.")],
  ],
  [
    /^The link to (.+) expired\. Link it again/,
    (workstation = "") => [msg`The link to ${{ workstation }} expired.`, LINK_AGAIN],
  ],
  [
    /^The link to (.+) lost its credential\. Link it again\.$/,
    (workstation = "") => [msg`The link to ${{ workstation }} can't be used anymore.`, LINK_AGAIN],
  ],
  [
    /^Pair (.+) again to bind its link to a key\.$/,
    (workstation = "") => [msg`The link to ${{ workstation }} can't be used anymore.`, LINK_AGAIN],
  ],
  [
    /^(.+) did not answer at (https?:.+)\.$/,
    (workstation = "", addresses = "") => [
      msg`${{ workstation }} did not answer at ${{ addresses }}.`,
    ],
  ],
  [
    /^Could not write ((?:\/|~|[A-Za-z]:\\).+)\.$/,
    (path = "") => [msg`Couldn't write ${{ path }}. Check that you have access to it.`],
  ],
  [
    /^Could not read ((?:\/|~|[A-Za-z]:\\).+)\.$/,
    (path = "") => [msg`Couldn't read ${{ path }}. Check that you have access to it.`],
  ],
  [/^This thread has no job \S+\.$/, () => [msg("Couldn't find this job in the thread.")]],
  [/^Could not read the log for job \S+\.$/, () => [msg("Couldn't read the job's output.")]],
  [
    /^Stop z3code on this machine, then run: (.+)$/,
    (command = "") => [msg`Stop z3code on the workstation, then run ${{ command }} there.`],
  ],
];

/** The table's words for a sentence of the server, or undefined for text it does not know. */
function knownServerText(sent: string): MarkedText | undefined {
  if (Object.hasOwn(SERVER_SENTENCES, sent)) return [SERVER_SENTENCES[sent]!];
  for (const [pattern, text] of SERVER_PATTERNS) {
    const match = pattern.exec(sent);
    if (match !== null) return text(...match.slice(1));
  }
  // "Could not create the worktree folder: <what Git said>"
  const reason = /^([^:]+): ([\s\S]+)$/.exec(sent);
  const lead = reason?.[1] === undefined ? undefined : `${reason[1]}.`;
  return lead !== undefined && Object.hasOwn(SERVER_SENTENCES, lead)
    ? [SERVER_SENTENCES[lead]!, ...serverText(reason![2]!)]
    : undefined;
}

const serverText = (sent: string): MarkedText => knownServerText(sent) ?? [sent];

const providerName = (id: string): string => PROVIDER_DISPLAY_NAMES[id as ProviderDriverKind] ?? id;

const editorName = (id: EditorId): string => EDITORS.find((editor) => editor.id === id)!.label;

const MISSING_PERMISSIONS: Partial<Record<string, string>> = {
  "orchestration:read": msg("This connection isn't allowed to view the workstation."),
  "orchestration:operate": msg("This connection isn't allowed to manage threads and projects."),
  "settings:write": msg("This connection isn't allowed to change workstation settings."),
  "providers:manage": msg("This connection isn't allowed to manage providers."),
  "environment:maintain": msg("This connection isn't allowed to maintain the workstation."),
  "diagnostics:read": msg("This connection isn't allowed to view diagnostics and usage."),
  "terminal:read": msg("This connection isn't allowed to view terminals."),
  "terminal:operate": msg("This connection isn't allowed to use terminals."),
  "source-control:write": msg("This connection isn't allowed to manage branches and worktrees."),
  "filesystem:read": msg("This connection isn't allowed to read files."),
  "filesystem:write": msg("This connection isn't allowed to write files."),
  "instructions:manage": msg("This connection isn't allowed to edit instruction files."),
  "access:read": msg("This connection isn't allowed to view who has access."),
  "access:write": msg("This connection isn't allowed to manage access."),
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

const GIT_FAILURES: Record<GitCommandFailureReason, string> = {
  authentication_failed: msg(
    "Git couldn't sign in to the remote. Check the workstation's Git credentials, then try again.",
  ),
  branch_already_exists: msg("A branch with this name already exists. Choose another name."),
  branch_checked_out_in_worktree: msg(
    "This branch is already checked out in another worktree. Use that worktree or choose another branch.",
  ),
  config_locked: msg(
    "Another Git process is using this repository's configuration. Wait for it to finish, then try again.",
  ),
  host_key_unverified: msg(
    "Git doesn't trust the remote's host key yet. Connect to it once from a terminal on the workstation, then try again.",
  ),
  not_a_repository: msg("This folder is not a Git repository."),
  path_already_exists: msg("The worktree's folder already exists. Choose another name."),
  push_rejected_by_remote: msg(
    "The remote rejected the push. Push this branch from a terminal to see the server's message.",
  ),
  push_rejected_non_fast_forward: msg(
    "The remote has commits this branch doesn't have. Pull or rebase, then push again.",
  ),
  ref_name_conflict: msg(
    "This branch name clashes with an existing branch, such as “a” and “a/b”. Choose another name.",
  ),
  ref_not_found: msg("Couldn't find this branch or commit. It may have been deleted."),
  remote_unreachable: msg(
    "Couldn't reach the remote repository. Check its address and your network, then try again.",
  ),
  tag_would_be_clobbered: msg(
    "A tag here differs from the one on the remote. Update your tags from a terminal, then try again.",
  ),
};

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
export const THREAD_FAILED = msg("Couldn't load this thread. Try again.");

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

function entriesFailure(error: EntriesError, otherwise: string): MarkedText {
  const path = error.normalizedCwd ?? error.cwd ?? "";
  switch (error.failure) {
    case "workspace_root_not_found":
      return [
        msg`Couldn't find the project's folder ${{ path }}. It may have been moved or deleted.`,
      ];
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
};

export function contractErrorText(error: Error): MarkedText | undefined {
  if (!("_tag" in error) || typeof error._tag !== "string") return undefined;
  if (!Object.hasOwn(CONTRACT_ERROR_TEXT, error._tag)) return undefined;
  const text = CONTRACT_ERROR_TEXT[error._tag as ContractError["_tag"]] as (
    error: Error,
  ) => MarkedText | undefined;
  return text(error);
}
