# Assign a task from beads

Install [beads](https://github.com/steveyegge/beads) on the workstation and make sure `bd` works in the project. A project with its own `.beads` folder uses that database. For other projects, set **Settings → Tasks → Task directory** to a folder containing your shared database.

Open **Tasks**. **Waiting on you** lists the blocked tasks with their latest note, and **Ready to hand out** lists the ones an agent can start. If you only want to see tasks tagged for your attention, set **Waiting label filter** to a pattern such as `wait:*`. Tasks that have waited for more than a week fold away at the end. Use **Refresh** after changes made in a terminal.

## Give an agent a task

1. Choose the agent and model beside **Ready to hand out**.
2. Select **Hand out** next to a task. z3code claims the task, starts a thread with its description and adds the thread reference to the task. If the claim fails, no thread starts.
3. Follow the conversation in that thread. When the agent needs your answer, the question can appear on the blocked task.

An assignment uses the same workspace choice as a new thread. In a Git repository it starts in a separate worktree unless you or the [project settings](./project-settings.md) select the current checkout. Thin mode always uses the current checkout.

If the work finishes with the task still assigned, choose **Close task** to mark it complete or **Release task** to make it available again. An interruption or failure releases an outstanding claim. A task the agent has already closed or blocked stays that way. The app does not claim a task on behalf of a different owner.

## Send work to another workstation

Use [Send to workstation](./remote-access.md#send-work) in the thread. The database stays on the original workstation. The other agent receives the task reference with your brief. The original workstation adds a note when the work leaves and when the result returns.

For commands that run at a time you choose, use scheduled tasks instead. For a long-running command in a thread, use a [job](./sessions.md).
