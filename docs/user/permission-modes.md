# Permission modes

Permission modes control when an agent must ask for your approval before running commands or editing files. Set the mode per thread from the composer (`mod+shift+a` or the model picker's **Permissions** menu).

Configure the default for new threads in **Settings → Threads → New threads → Permissions** (default: **Full access**; projects can override).

| Mode                  | Behavior                                                                                  |
| --------------------- | ----------------------------------------------------------------------------------------- |
| **Supervised**        | Requests approval for commands and file changes.                                          |
| **Auto-accept edits** | Approves file edits automatically; commands and other actions may still ask.              |
| **Auto**              | Uses the provider's automatic review to approve routine actions and ask about risky ones. |
| **Full access**       | Runs commands and edits without approval prompts.                                         |

Permission modes never stop an agent from asking clarifying questions.

## Answer a request

The request opens above the message box with the full command, file change or permission, and the turn waits for you.

- **Approve** (`mod+Enter`) or **Decline** (`mod+Backspace`) it. The shortcuts work while the message box is empty and no menu covers the request, and only for the request that is open. In a side chat they answer the side chat's request.
- A click or key press within half a second of a request opening doesn't answer it, so a double click can't approve the next one.
- Sending a message while requests wait declines them. The card says so as you type.
- More choices, such as approving for the session or stopping the turn, are in the menu next to **Decline**.
- When several requests wait, one is open at a time. Select another to open it.
- A subagent's requests appear in the parent conversation with the subagent's name, so you can answer without switching threads.
- If a decision can't be delivered, the reason appears on the request and you can try again.

The conversation keeps a line for each answered request, marked **Approved** or **Declined**.

## Provider differences

Providers enforce permissions differently, and some read-only actions proceed even in **Supervised**:

- **Auto mode**: Supported by Codex, Claude, and Antigravity (account-dependent; falls back to Supervised if unavailable). ACP agents run everything without asking. Other providers without an equivalent (including OpenCode) fall back to asking.
- **Claude**: In **Auto**, asks about actions its review leaves open (unavailable if disabled in Claude settings or by the model). In **Full access**, Claude's own settings can still require approval or block dangerous removals. While an approval is pending, typing a reply declines it with feedback directly to that agent or subagent.
- **Codex**: In **Full access**, skips dangerous-command prompts, though managed network restrictions can still prompt unless commands were allowed for the session.
- **Antigravity**: May still send native approval prompts in **Full access**.
- **ACP agents**: z3code answers their approval requests according to the selected mode; see [ACP permissions](./providers-acp.md#permissions-and-terminals).

See the [provider guides](./README.md#agents) for provider-specific setup and limits.
