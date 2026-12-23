/**
 * What a person reads for text the server wrote in English: the `detail` or `message` of an error,
 * or a failure it recorded, such as why a scheduled run did not start. Text that is not listed here
 * is someone else's, such as Git's or an agent's, and shows as sent.
 */
import {
  type GitCommandFailureReason,
  PROVIDER_DISPLAY_NAMES,
  type ProviderDriverKind,
} from "@t3tools/contracts";
import { msg } from "gt-i18n";

import type { MarkedText } from "./translatable.ts";

const CHOOSE_TEXT_MODEL = msg("Choose another text generation model in Settings → Providers.");
const LINK_AGAIN = msg("Link it again with a new pairing code from there.");
export const PROJECT_GONE = msg("Couldn't find this project. It may have been removed.");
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

export const GIT_FAILURES: Record<GitCommandFailureReason, string> = {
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

/** Sentences the server sends as an error's text, by what it sends. */
export const SERVER_SENTENCES: Readonly<Record<string, string>> = {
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
  "Project no longer exists.": PROJECT_GONE,
  "Project not found.": PROJECT_GONE,
  "Project identity changed.": msg("The project changed in the meantime. Try again."),
  "Worktree setup cancelled.": msg("The worktree's setup was canceled."),
  "The provider could not roll back this conversation. Try again; if it keeps failing, check the provider and server logs.":
    msg(
      "The provider couldn't rewind this conversation. Try again. If it keeps failing, check the provider and the server logs.",
    ),
  "Git's index is locked. Wait for other Git operations to finish, then try again.": msg(
    "Another Git process is using this repository. Wait for it to finish, then try again.",
  ),
  "File restore requires an isolated worktree. This workspace may contain changes from another thread or a side chat. Rewind the conversation without restoring files instead, or delete side chats you no longer need.":
    msg(
      "Files can only be restored in a worktree of the thread's own, because another thread or a side chat may have changed this folder. Rewind the conversation without restoring files, or delete side chats you no longer need.",
    ),
  "This thread's project no longer exists.": msg("This thread's project no longer exists."),
  "This thread has no messages to title yet.": msg("This thread has no messages to title yet."),
  "Title generation failed.": msg("Title generation failed."),
  "A previous occurrence is held in the thread queue. Resume or remove it to run this task again.":
    msg(
      "A previous occurrence is held in the thread queue. Resume or remove it to run this task again.",
    ),
  "The run failed.": msg("The run failed."),
  "The run was stopped.": msg("The run was stopped."),
  "The run was cancelled.": msg("The run was canceled."),
  "The run was rolled back.": msg("The run was rewound."),
  "The filled-in prompt is too long.": msg("The prompt is too long once it is filled in."),
  "The task was deleted before this delivery ran.": msg(
    "The task was deleted before this request ran.",
  ),
  "The task was replaced before this delivery ran.": msg(
    "The task was replaced before this request ran.",
  ),
  "The task's trigger changed before this delivery ran.": msg(
    "The task's trigger changed before this request ran.",
  ),
  "The task was paused before this delivery ran.": msg(
    "The task was paused before this request ran.",
  ),
  "Could not read the record of leftover git metadata.": msg(
    "Couldn't read the list of Git data left behind by earlier cleanups.",
  ),
  "Terminal shell preparation timed out.": msg("The terminal took too long to start. Try again."),
  "z3code could not start this turn. Send the message again; if it keeps failing, check the server logs.":
    msg(
      "Couldn't start this turn. Send the message again. If it keeps failing, check the server logs.",
    ),
  "z3code could not confirm that your answer reached the agent. If the run stays stuck, stop it and try again.":
    msg(
      "Couldn't confirm that your answer reached the agent. If it stays stuck, stop it and try again.",
    ),
  "Run preparation failed.": msg("Couldn't prepare the run."),
  "Workspace preparation failed.": msg("Couldn't prepare the thread's folder."),
  "Start a conversation before compacting this thread.": msg(
    "Start a conversation before compacting this thread.",
  ),
  "This provider does not support /compact. Start a new thread to continue with a fresh context.":
    msg(
      "This provider can't compact a thread. Start a new thread to continue with a fresh context.",
    ),
  "Killed: out of memory.": msg("Killed: out of memory."),
  "Claude API rate limit reached. Try again later.": msg(
    "Claude API rate limit reached. Try again later.",
  ),
  "Provider turn failed.": msg("The provider couldn't finish this turn."),
  "Provider runtime failed.": msg("The provider stopped unexpectedly."),
  "This thread's request is too large for the provider (HTTP 413), so retrying fails the same way. Start a fresh session with /clear, or continue in a new thread.":
    msg(
      "This thread's request is too large for the provider (HTTP 413), so retrying fails the same way. Start a fresh session with /clear, or continue in a new thread.",
    ),
  "The provider needs you to sign in. Sign in with its own CLI or app, then retry the turn.": msg(
    "The provider needs you to sign in. Sign in with its own CLI or app, then retry the turn.",
  ),
  "z3code could not confirm whether conversation history reached the provider. Retry the turn to recover the session.":
    msg("Couldn't confirm that the conversation so far reached the provider. Retry the turn."),
  "The request leaves too little context for a provider handoff. Shorten the request or use a larger-context model; the current request has not been truncated.":
    msg(
      "This message leaves too little room for the conversation so far. Shorten it, or choose a model with a larger context.",
    ),
  "The target provider still has background work running. Wait for it to finish or stop it before retrying the handoff.":
    msg(
      "The provider you switched to still has background work running. Wait for it to finish or stop it, then try again.",
    ),
  "The provider could not start this turn.": msg("The provider couldn't start this turn."),
  "The provider event stream closed unexpectedly.": msg("The provider stopped unexpectedly."),
  "The provider session could not be opened.": msg("Couldn't open the provider's session."),
  "The provider conversation could not be resumed.": msg(
    "Couldn't resume the provider's conversation.",
  ),
  "the previous turn is still running.": msg("The previous turn is still running."),
  "an attachment could not be read.": msg("An attachment could not be read."),
  "Retry the turn; if it keeps failing, check the provider setup and server logs.": msg(
    "Retry the turn. If it keeps failing, check the provider's setup and the server logs.",
  ),
  "Retry the turn; if it keeps failing, check the provider and server logs.": msg(
    "Retry the turn. If it keeps failing, check the provider and the server logs.",
  ),
  "Retry the turn; if it keeps failing, check Claude and the server logs.": msg(
    "Retry the turn. If it keeps failing, check Claude and the server logs.",
  ),
  "Check that the provider is installed and signed in, then retry the turn.": msg(
    "Check that the provider is installed and signed in, then retry the turn.",
  ),
  "Check the server logs for the provider's output, then retry the turn.": msg(
    "Check the server logs for the provider's output, then retry the turn.",
  ),
  "It was denied access to a file or folder (EPERM). On macOS, allow z3code under System Settings > Privacy & Security > Files and Folders, or move the project out of Desktop, Documents, or Downloads, then retry the turn.":
    msg(
      "It was denied access to a file or folder (EPERM). On macOS, allow z3code under System Settings > Privacy & Security > Files and Folders, or move the project out of Desktop, Documents, or Downloads, then retry the turn.",
    ),
  "Claude timed out while starting up.": msg("Claude took too long to start."),
  "Claude timed out while registering its MCP tools.": msg(
    "Claude took too long to load its MCP tools.",
  ),
  "Claude Code could not find this conversation to resume. Send the message again to continue in a new Claude session with this thread's history.":
    msg(
      "Claude Code couldn't find this conversation. Send the message again to continue in a new Claude session with this thread's history.",
    ),
  "Claude is still running background agents or commands, and this model or setting change would end them. Wait for them to finish, or press Stop, then send the message again.":
    msg(
      "Claude is still running background agents or commands, and this model or setting change would end them. Wait for them to finish, or press Stop, then send the message again.",
    ),
  "Codex rejected the goal.": msg("Codex rejected the goal."),
  "OpenCode rejected the goal.": msg("OpenCode rejected the goal."),
  "OpenCode has no paused goal to resume.": msg("OpenCode has no paused goal to resume."),
  "ChatGPT sharing is unavailable for this account or workspace. Use another provider or check its sharing policy.":
    msg(
      "ChatGPT sharing is unavailable for this account or workspace. Use another provider or check its sharing policy.",
    ),
  "Your ChatGPT usage limit was reached. Check ChatGPT Usage settings for your available allowance.":
    msg(
      "Your ChatGPT usage limit was reached. Check ChatGPT Usage settings for your available allowance.",
    ),
  "You reached your workspace's limit for using ChatGPT in other apps. Ask your workspace admin to increase it.":
    msg(
      "You reached your workspace's limit for using ChatGPT in other apps. Ask your workspace admin to increase it.",
    ),
  "ChatGPT usage is temporarily unavailable. Try again shortly.": msg(
    "ChatGPT usage is temporarily unavailable. Try again shortly.",
  ),
  "ChatGPT is temporarily unavailable. Try again shortly.": msg(
    "ChatGPT is temporarily unavailable. Try again shortly.",
  ),
  "Codex used a feature that ChatGPT sharing does not support. Use another provider for this request.":
    msg(
      "Codex used a feature that ChatGPT sharing does not support. Use another provider for this request.",
    ),
  "Codex sent a tool namespace that ChatGPT sharing does not support. Use another provider for this request.":
    msg(
      "Codex used a feature that ChatGPT sharing does not support. Use another provider for this request.",
    ),
  "Codex sent an input item that ChatGPT sharing does not support. Use another provider for this request.":
    msg(
      "Codex used a feature that ChatGPT sharing does not support. Use another provider for this request.",
    ),
  "This app is not enabled for this ChatGPT connection. Use your existing CLI or another provider.":
    msg(
      "This app is not enabled for this ChatGPT connection. Use your existing CLI or another provider.",
    ),
  "ChatGPT does not support this request route.": msg(
    "ChatGPT sharing does not support this request.",
  ),
  "ChatGPT could not validate this connection. Check the selected account and sharing permissions.":
    msg(
      "ChatGPT couldn't verify this connection. Check the selected account and its sharing permissions.",
    ),
  "This ChatGPT grant does not authorize the request. Check the connection's sharing permissions.":
    msg(
      "This ChatGPT connection isn't allowed to make the request. Check its sharing permissions.",
    ),
  "ChatGPT could not authorize this connection. Check the client and sharing permissions.": msg(
    "ChatGPT couldn't verify this connection. Check the selected account and its sharing permissions.",
  ),
  "Codex could not verify this session's encrypted conversation history. Send another message to continue in a fresh session with the visible conversation history.":
    msg(
      "Codex couldn't read its own record of this conversation. Send another message to continue in a new session with the history you see here.",
    ),
  "The API key environment variable is not set.": msg(
    "The environment variable for the API key is not set on the workstation.",
  ),
  "That text generator no longer exists.": msg("That text generator no longer exists."),
  "The text generation model is not a text generator.": msg(
    "The model chosen for text generation can't generate text.",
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
    () => [LAYOUT_COMMAND, msg("This connection cannot run it.")],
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
  [
    /^Failed to spawn PTY process(?: '(.+?)')? with \S+\.(?: Tried shells: (.+)\.)?$/,
    (shell, tried) => {
      const shells = shell ?? tried;
      return [
        shells === undefined
          ? msg("Couldn't start the terminal.")
          : msg`Couldn't start the terminal with ${{ shells }}.`,
        msg("Check the default shell on the workstation."),
      ];
    },
  ],
  [
    /^Filter (\d+) \((.+)\) did not match\.$/,
    (index = "", path = "") => [msg`Filter ${{ index }} (${{ path }}) did not match.`],
  ],
  [
    /^Workspace preparation failed(?: during [a-z ]+)?: ([\s\S]+)$/,
    (detail = "") => [msg("Couldn't prepare the thread's folder."), ...serverText(detail)],
  ],
  [
    /^Git metadata at (.+?) could not be deleted: ([\s\S]+)$/,
    (path = "", detail = "") => [
      msg`Couldn't delete the Git data at ${{ path }}.`,
      ...serverText(detail),
    ],
  ],
  [
    /^git(?: worktree (?:add|remove))?: ([\s\S]+?)(?: \(([a-z_]+)\))?$/,
    (detail = "", reason = "") =>
      Object.hasOwn(GIT_FAILURES, reason)
        ? [GIT_FAILURES[reason as GitCommandFailureReason]]
        : serverText(detail),
  ],
  [
    /^Message exceeds ([\d,]+) characters after expanding quotes\. Shorten it and try again\.$/,
    (limit = "") => [
      msg`This message is longer than ${{ limit }} characters with its quotes. Shorten it and try again.`,
    ],
  ],
  [
    // "The provider could not start this turn: the previous turn is still running. Retry the turn; …"
    /^(.+?\.) ((?:Retry the turn;|Check that the provider is |Check the server logs for |It was denied access ).+)$/,
    (problem = "", advice = "") => [...serverText(problem), ...serverText(advice)],
  ],
  [
    /^(?:the|The) provider process exited(?: with code (\d+)| after signal (\w+))?\.$/,
    (code, signal) => [
      code !== undefined
        ? msg`The provider's process exited with code ${{ code }}.`
        : signal !== undefined
          ? msg`The provider's process was ended by ${{ signal }}.`
          : msg("The provider's process exited."),
    ],
  ],
  [
    /^Claude Code process (?:exited with code (\d+)|terminated by signal (\w+))(?: before it started)?\.?$/,
    (code, signal = "") => [
      code !== undefined
        ? msg`The provider's process exited with code ${{ code }}.`
        : msg`The provider's process was ended by ${{ signal }}.`,
    ],
  ],
  [
    /^Claude Code exited before it started: (--dangerously-skip-permissions) cannot be used with root/,
    (flag = "") => [
      msg`Claude Code doesn't start as the root user with ${{ flag }}. Run z3code as another user, or choose another permission mode.`,
    ],
  ],
  [
    /^(.+) lists no models to test with\.$/,
    (name = "") => [msg`${{ name }} lists no models to test with.`],
  ],
  [
    /^Claude could not authenticate\. Run (`[^`]+`) on this environment's machine(?: from (".+"), with CLAUDE_CONFIG_DIR set to (".+"))?, then start a new thread\./,
    (command = "", folder, configuration = "") => [
      folder === undefined
        ? msg`Claude is not signed in. Run ${{ command }} on the workstation, then start a new thread.`
        : msg`Claude is not signed in. On the workstation, run ${{ command }} in ${{ folder }} with CLAUDE_CONFIG_DIR set to ${{ configuration }}, then start a new thread.`,
      msg("If it uses an API key, check the credentials in its settings."),
    ],
  ],
  [
    /^The agent did not accept the model "(.+)"\. Choose another model for this provider, then retry\.$/,
    (model = "") => [
      msg`The agent did not accept the model ${{ model }}. Choose another model for this provider, then retry.`,
    ],
  ],
  [
    /^Claude could not read the --append-system-prompt-file launch argument at (.+)\. Fix the path in /,
    (path = "") => [
      msg`Claude couldn't read ${{ path }}, which its launch argument --append-system-prompt-file names. Fix the path in the Claude launch arguments, then send the message again.`,
    ],
  ],
  [
    /^The (--append-system-prompt\S*) launch argument has no (?:text|file path)\. Add it /,
    (flag = "") => [
      msg`The launch argument ${{ flag }} has no value. Add it in the Claude launch arguments, then send the message again.`,
    ],
  ],
  [
    /^Claude could not read the --settings launch argument.* as a JSON object\. Fix it /,
    () => [
      msg(
        "Claude couldn't read its launch argument --settings as a JSON object. Fix it in the Claude launch arguments, then send the message again.",
      ),
    ],
  ],
  [
    /^The goal objective is (\d+) characters; Codex supports at most (\d+)\./,
    (length = "", limit = "") => [
      msg`The goal has ${{ length }} characters. Codex takes at most ${{ limit }}. Shorten it and send /goal again.`,
    ],
  ],
  [
    /^Codex's managed requirements do not allow `(.+)` `(.+)`, which /,
    (setting = "", value = "") => [
      msg`Your organization's Codex rules don't allow ${{ value }} for ${{ setting }}. Choose another permission mode for this thread.`,
    ],
  ],
];

/** The table's words for a sentence of the server, or undefined for text it does not know. */
export function knownServerText(sent: string): MarkedText | undefined {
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

export const serverText = (sent: string): MarkedText => knownServerText(sent) ?? [sent];

export const providerName = (id: string): string =>
  PROVIDER_DISPLAY_NAMES[id as ProviderDriverKind] ?? id;
