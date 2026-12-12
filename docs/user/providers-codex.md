# Codex

z3code runs OpenAI's Codex CLI on your environment and uses the CLI's own sign-in.

## Set up Codex

Install the [Codex CLI](https://developers.openai.com/codex/cli) and run `codex login` in a terminal on the workstation. Then enable Codex in **Settings → Providers**. Set **Binary path** or **CODEX_HOME path** if you use a custom CLI installation or home directory.

## Choose MCP servers before the first message

In the thread details, expand **MCP servers**. **All** starts servers from the Codex configuration. **Only** starts the ones you select. With no servers selected it behaves like **None**. The selection applies on the next turn, including the first.

z3code's own tools remain available. For sign-in or a change to a server definition, use Codex on the workstation.

## Use multiple accounts

Configure multiple CLI logins with a **shadow home** so work and personal accounts can continue the same threads:

```bash
mkdir -p ~/.codex_personal
CODEX_HOME=~/.codex_personal codex login
```

| Instance       | CODEX_HOME path | Shadow home path    |
| -------------- | --------------- | ------------------- |
| Codex Work     | `~/.codex`      | _(leave empty)_     |
| Codex Personal | `~/.codex`      | `~/.codex_personal` |

- Both instances must share the same **CODEX_HOME path**. Keep the shadow directory fresh. Don't copy your full Codex home into it.
- The shadow account needs file-based credential storage (`auth.json`); see [OpenAI's credential storage guide](https://learn.chatgpt.com/docs/auth#credential-storage).
- Use a separate **CODEX_HOME path** (no shadow home) if you want completely isolated sessions.

To switch accounts mid-thread, pick another compatible Codex instance sharing the same **CODEX_HOME path** from the model picker.

## Features and options

- **Image generation**: Supported when your Codex version, model, and account allow it. If disabled in Codex config, add `-c features.image_generation=true` to the instance's **Launch arguments** (applies to new sessions).
- **Async questions**: Codex can ask a question while continuing to work; answer in the question panel (steers the active turn or starts a new one) or dismiss it without sending.
- **App access approvals**: Respond to external app access requests directly in chat (one-time, session, or permanent depending on the tool).

[Compare instructions](./instructions.md) to see the files and skills reported by the latest session. [Usage](./usage.md) explains the meters below a reply.
