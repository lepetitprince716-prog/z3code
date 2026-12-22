# Claude

z3code uses your local Claude Code CLI, skills, and plugins.

## Set up Claude Code

Install [Claude Code](https://claude.com/product/claude-code) and run `claude auth login` in a terminal on the workstation. Then enable Claude Code in **Settings → Providers**. Set **Binary path** if the CLI is not on the server's `PATH`.

## Multiple accounts and presets

Isolate separate Claude accounts or router presets with distinct `CLAUDE_CONFIG_DIR` directories:

```bash
mkdir -p ~/.claude_personal
CLAUDE_CONFIG_DIR=~/.claude_personal claude auth login
```

Add a second Claude instance under **Settings → Providers**. Point **CLAUDE_CONFIG_DIR path** to the directory you signed in with. Leave it empty for the default directory.

- Existing threads can only switch between Claude instances sharing the same config directory.
- Keep credentials in Claude Code. Use **Variables** for non-sensitive overrides only: a name that looks like a key is not saved.
- Paths in `--settings` and `--append-system-prompt-file` expand `~` to the server's home directory; other relative paths resolve from the thread's workspace.

## Code Mode

Enable **Code Mode** for the Claude instance in **Settings → Providers** and start a new session. The switch asks Claude Code to let the model call tools from JavaScript. Claude Code decides whether your model, account and policies support it. If the CLI asks you to confirm the feature, do that in a terminal first.

Expand the completed work in a turn to see the tools the script used. Select the script to inspect the JavaScript and its output. Some versions confirm Code Mode only after a script runs. If Claude Code declines, the thread shows the reason and the ordinary tools remain available.

## Compact long conversations

- **Auto-compact threshold**: Set **Auto-compact after** (`100000`–`1000000` tokens) in the Claude instance settings to trigger summarization earlier without changing the model's context window.
- **Manual compaction**: Send `/compact` in chat.
- **Idle compaction (>200k tokens)**: Configure **Settings → Providers → Compact idle threads** (overridable per instance):
  - **When you return** (default): Shows a **Compact** chip next to Send once Claude's prompt cache expires (~1 hour on subscriptions, 5 min on API/Bedrock/Vertex). Click it to switch to **Keep** if you want full history.
  - **Before the cache expires (beta)**: Automatically sends `/compact` shortly before the cache expires while history is still cached (falls back to **When you return** if missed).
  - **Never**: Disables idle compaction prompts.

## Steering, usage limits, and tasks

- **Steering**: Steered messages wait until Claude finishes its active tool calls, then enter the same turn (or queue for the next turn if Claude exits or drops them).
- **Usage limits**: Mid-turn limit hits display the window and reset time; Claude holds the turn until reset, or you can stop and resume later.
- **Task lists**: Add `CLAUDE_CODE_ENABLE_TODO_TOOLS=1` in the instance's **Environment → Variables** to show Claude's task list progress in the thread.
- **Auto mode**: Uses Claude Code's native auto mode (disabled if `disableAutoMode` is set in Claude's managed, user, or project settings). See [Permission modes](./permission-modes.md).

## Skills and MCP servers

Use `$` to pick a skill. Configure and sign in to MCP servers with Claude Code on the workstation. See [MCP servers and skills](./tools.md) and [instruction files](./instructions.md).
