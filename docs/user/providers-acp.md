# ACP providers

T3 Code runs ACP-compatible commands installed on the workstation. Its built-in provider integrations are also available in **Settings → Providers**.

T3 Code negotiates ACP v2 preview when supported and falls back to ACP v1 automatically. For `claude-agent-acp`, set `CLAUDE_AGENT_ACP_EXPERIMENTAL_V2=0` in the instance's environment overrides if you need ACP v1.

## Add an agent

For Cursor, choose **Settings → Providers → Add provider → Cursor**. The preset runs `cursor-agent acp`. If your Cursor CLI uses a different executable name, enter its path and keep `acp` as the first argument. Cursor handles sign-in in the terminal.

In **Settings → Providers → Add provider → Show more → Local ACP command**, enter the executable path or name, its arguments, and a display name. Arguments are passed literally without shell expansion. For example, use `dsh` with `--profile` and `acp` on separate rows.

Install the agent and sign in using its CLI in a terminal on the workstation before starting a thread.

## Models, commands, and native sessions

- **Models & options**: Reported automatically by the agent in the model picker. Add unlisted model IDs under **Custom models**.
- **Commands & skills**: Agent slash commands appear under **Provider** in `/`; `$`-prefixed commands appear in the `$` skill menu.
- **Native sessions**: When supported by the agent, expand its provider card, choose a project, and select **List sessions** to import existing sessions into T3 Code threads.
- **Text generation**: ACP agents start with their own MCP servers and plugins, so they are not offered for generated thread titles. Use a text generator or another provider instead.

## Permissions and terminals

ACP agents enforce their own sandbox and approval rules (switchable via their mode picker in model options). When an agent asks for approval, T3 Code answers according to the thread's [permission mode](./permission-modes.md):

- **Supervised**: Shows approval requests in chat.
- **Auto-accept edits**: Auto-approves edits inside the thread's folders; asks for everything else.
- **Auto** and **Full access**: Approves automatically.

File reads and searches never wait for approval.

## Checkpoints

Checkpoint rollback restores workspace files as usual. Because ACP agents cannot rewind their own conversation, the next turn starts a fresh session with the kept conversation history.
