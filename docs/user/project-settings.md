# Settings and project overrides

z3code separates **device preferences** (saved locally per browser/device, like Appearance and Confirmations) from **server settings** (stored on each workstation, like Threads and Worktrees).

## Scope and inheritance

A page that can differ between projects or workstations has a menu for each in its header. Choose what you are editing there:

- **All workstations**: Bulk-edits every currently connected workstation (offline workstations keep their values). Controls show **Mixed** where workstations disagree.
- **Project scope**: Creates a project override for that setting without changing workstation defaults. Settings that cannot be overridden appear read-only. Opening a project in **Settings → Projects** shows that project only and leaves the scope of the other pages alone.
- **Inheritance order**: `Project override` → `Workstation setting` → `z3code.json` in the repo → `Built-in default`. Leave a setting on **Inherit** to defer to the next tier.
- Click the **layers icon** beside a server setting to inspect its inheritance chain, jump to overriding projects, or **Reset all** back to the workstation default.
- **Per-project providers**: With a project selected in **Settings → Providers**, toggling a provider enables or disables it for that project only (in either direction). Running turns finish; no new turns start on a disabled provider.

## Pin and archive projects

- **Pin**: Pinned projects sort first in project pickers, the command palette, and the sidebar filter (`mod+shift+p` on a highlighted row, or **Settings → Projects**).
- **Archive**: Archive finished projects in **Settings → Projects**. Archived projects leave pickers while keeping their threads, settings, and files; unarchive anytime from Settings.
- Pinning or archiving a project that exists on multiple workstations requires all of those workstations to be connected.

## Project icons and multi-repo projects

- **Icons**: In **Settings → Projects**, set an icon, emoji, monogram, or image (applies across checkouts). Without one, z3code generates a two-character monogram (or single CJK character) from the project name.
- **Multiple repositories**: See [Projects with several repositories](./multi-repo-projects.md).

## Worktree settings

New threads in an existing Git repository start in a separate worktree by default. Choose **Current checkout** to work in place. For projects with large local datasets, **Thin mode** keeps threads in the current checkout and limits checkpoints, Git status and `@` searches to tracked files.

Configure worktrees in **Settings → Worktrees** (workstation default or project override):

- **Projects inside another repository**: A project folder that sits inside a repository without being committed to it can't start a worktree; z3code names that repository's root instead of checking out the whole parent tree. Add the repository root as the project, or run `git init` in the folder and create an initial commit.

- **Worktree branch prefix**: New worktrees use the prefix (default `z3code`) followed by eight random hexadecimal characters, such as `z3code/4a1b2c3d`. Leave it empty to omit the prefix.
- **Sparse checkout**: Set `"worktreeSparsePatternsPath"` in `z3code.json` to a repo-relative file of Git sparse-checkout patterns (non-cone syntax; requires Git 2.35+; enables `extensions.worktreeConfig`).
- **Worktree location** (per workstation): Set an absolute path (e.g. `D:\worktrees` or `~/worktrees`) to store new worktrees elsewhere. Existing worktrees stay where they are; cleanup covers both folders.
- **Fast worktree checkout (macOS beta)**: Enable **Settings → Labs → Fast worktree checkout** (Git 2.42+) to clone new worktrees via APFS copy-on-write from a local cache. Falls back to normal checkout for cross-drive paths, sparse checkouts, or Git LFS/filter repos.

### Storage cleanup

Enable automatic cleanup in **Settings → Worktrees → Cleanup** (off by default; runs on startup, on change, and hourly). Projects can set **Automatic worktree cleanup** to **Inherit**, **Off**, or **Custom**.

- **Turning a rule on**: Rules that wait a number of days ask for that number first. Nothing is deleted until you choose **Turn on**.
- **Triggers**: Inactive days, days after settlement (`0` = next cleanup), or settled/archived threads with no commits beyond the default branch.
- **Safety**: Active sessions and shared worktrees are never removed. **Keep worktrees with local changes** defaults to **Uncommitted changes** (protects tracked edits and untracked files; removes ignored files like `.env`/build output). Choose **Any local files** (also protects ignored files except `node_modules`) or **Edited tracked files** (protects tracked edits only).
- **Delete with deleted threads**: Enable **Delete worktrees with deleted threads** to delete a worktree once its last thread is deleted. **Keep worktrees with local changes** decides which ones stay; by default a worktree whose only local files are ignored ones, such as `.env`, is deleted.
- **Scratch folders**: Inactive and settled rules also apply to [no-project scratch folders](./thread-sidebar.md#start-without-a-project) (skipped if they contain a Git repo or enabled scheduled task). Because scratch files aren't in Git, deleted files cannot be recovered.
- **Manual run**: Click **Delete now** to run rules immediately and inspect what was removed, kept, or orphaned (untracked folders are listed but never auto-deleted).
- **Logs**: Check the workstation's log retention settings under Maintenance.

## Large working directories

Turn on [Thin mode](./diffs.md#large-projects) for projects with many untracked files. This is a per-project choice on each workstation.

## Scheduled tasks and webhooks

Create and manage scheduled tasks in **Settings → Scheduled tasks**.

- **Schedules**: Recurring fixed-time schedules use the target workstation's time zone. **Once** uses your local time zone (runs on reconnect if offline).
- **Destination**: Choose **New thread each run**, **One thread, continuing the conversation**, or **One thread, fresh session each run**. Deleting a target thread deletes tasks bound to it; archiving a target thread causes runs to fail (settle it instead).
- **Controls**: Edit, pause, resume, run now (except webhook tasks), or delete from the list. **Run now** offers a link to the thread it started. Each task shows when it last ran and whether that run failed.

### Webhook tasks

Choose **On webhook** as a task's schedule to trigger runs from external services (e.g., GitHub PR or CI events). Send requests directly to an address that can reach the workstation. The URL appears as soon as you create the task, and **Copy webhook URL** in the task's menu copies it later. Click **Rotate** to invalidate and replace the URL.

- **Prompt placeholders**: Insert `{{body.path}}`, `{{headers.name}}`, `{{query.name}}`, `{{body}}`, or `{{request}}`. Missing values render empty.
- **Untrusted input protection**: Placeholder values are wrapped in `<webhook-data-…>` tags, and `$`/`@`/leading `/` tokens are neutralized so untrusted payloads can't invoke skills or commands.
- **Signatures**: Enable **Require signature** to verify HMAC signatures (for GitHub, keep `x-hub-signature-256`, hex, and `sha256=` prefix and use `application/json`). Set the shared signing key in the server environment and enter only its variable name. A signed webhook rejects deliveries if the variable is missing.
- **Filters**: Add conditions (using paths without braces, e.g. `headers.x-github-event` equals `pull_request`, or `body.action` is one of `opened, reopened`). All filters must match; non-matching requests are logged as **Filtered**.
- **Repeated requests**: Set a **Duplicate request key** (e.g. `{{headers.delivery-id}}`; ignores repeats for 7 days) or fill in **Combine requests by** (e.g. `{{body.id}}`) and **Wait before running** (10–3600 seconds, 120 by default): requests with the same key that arrive within this time run once, with the latest one. Combined requests are rate-limited to 60/min (`HTTP 429`).
- **Debugging**: Open **Deliveries** from a task's menu to inspect recent payloads and rendered prompts.
