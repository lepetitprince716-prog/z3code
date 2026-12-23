# Subagents and delegation

z3code supports running parallel agents, either spawned natively by a provider or delegated through z3code's orchestration tools, so a parent thread can split up research, implementation, or reviews across models, worktrees, or workstations.

## Two kinds of subagents

| Type                         | How it starts                                                                                                                                                                  | Interactive?                                 | Where approvals go                                       |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------- | -------------------------------------------------------- |
| **Delegated subagent**       | Agent calls `delegate_task` (supports choosing another provider/model, an isolated git worktree, or a [linked workstation](./remote-access.md#add-a-workstation-to-z3connect)) | Yes, it has its own composer                 | In the child thread (and surfaced via parent)            |
| **Provider-native subagent** | Spawned internally by Claude, Codex, Antigravity, or Pi                                                                                                                        | Read-only. Message the parent thread instead | Bubbles up to the parent thread with the subagent's name |

> Tip: Type `@` and part of a model name (such as `@opus` or `@opus:opencode`) in your prompt to tell the agent which model to delegate to without changing the current thread's model.

A delegated subagent on the same workstation starts without the parent's conversation. Beside the task it receives where to read your latest request, the parent's folder, branch and commit, its uncommitted files, and the last command that finished with its result. A subagent in its own worktree starts from the commit and is told which uncommitted changes it does not have. The task shown in the thread stays as the parent wrote it.

## Follow and manage subagents

- **Inspect**: Click a subagent card in the conversation or open **Subagents** in the thread to view its timeline.
- **Right panel or main view**: Subagents open as a tab in the right panel by default (`Cmd`/`Ctrl`-click or middle-click opens in the main view). Change the default in **Settings → Chat → Open subagents and side chats in**.
- **Stopping & archiving**: Pressing **Stop** on a parent thread also stops its delegated subagents. Wait for or cancel active delegated tasks before archiving the parent thread.
- **Permissions**: A delegated subagent can never exceed its parent thread's [permission mode](./permission-modes.md).
- **Structured results**: An agent can give `delegate_task` a JSON Schema (`outputSchema`). z3code checks the subagent's result against it and returns the result as JSON along with the subagent's last message. Tasks sent to another workstation don't support this.
- **Work receipt**: When a delegated task ends, the parent agent also gets what z3code recorded: the files the subagent's edit tools changed, how many commands it ran and how many failed, and the last five commands with their exit codes. Files changed by commands aren't listed, and tasks sent to another workstation don't return a receipt.
- **Workstations**: A [dispatch](./remote-access.md#send-work) starts a thread on the other workstation. The result wakes the parent. Pair your browser with that workstation if you also want to open its threads.
