# Antigravity

z3code runs Google's Antigravity ACP agent from an `agy` executable installed on the workstation.

## Set up Antigravity

Install the [Antigravity CLI](https://antigravity.google/docs/getting-started) on the workstation. Enable **Antigravity** in **Settings → Providers**. The app looks for a compatible `agy` on `PATH`; set **Binary path** to pin a specific executable. Install CLI updates outside the app.

For a Google account or Gemini Enterprise, copy the sign-in command shown for the instance in **Settings → Providers** and run it in a terminal on that workstation. It uses the instance's executable and isolated profile. Signing in to the CLI's default profile does not sign in to an instance.

Use the command shown for that instance so the CLI signs in to the same profile z3code will launch. If you're using a provider key, configure it in the workstation environment. Don't paste it into a thread.

## Models, planning, and goals

- Models (including Claude and GPT when included in your plan) and thinking levels come from your Antigravity account.
- Use `/plan` for planning, `/compact` to summarize (if supported by your runtime), or `/clear` for a fresh session.
- **Edit from here** starts a fresh Antigravity session with the kept conversation history.
- **Native goals**: Send `/goal <objective>` when supported by your runtime. Use **Stop** to interrupt, then tell Antigravity to stop pursuing it before starting new work (`pause`/`resume`/`clear` are not supported).
- **Subagents**: Batched subagent activity is inspectable read-only via **Subagent work**.
- Antigravity creates empty `.gemini/skills` and `.agents/skills` directories in workspaces on start (untracked by Git).

### Skills and attachments

- **Project skills**: Loaded in priority order from `.gemini/skills`, `.agents/skills`, then `.agent/skills`.
- **Global skills**: Loaded from `~/.gemini/config/skills` or `~/.gemini/antigravity-cli/skills` (list `~/.agents/skills` in `~/.gemini/config/skills.json` or `.agents/skills.json` to include it).
- **Global MCP servers**: Servers in `~/.gemini/config/mcp_config.json` are available in Antigravity threads. A new session gives its profile MCP servers up to 10 seconds to finish starting before the first turn. While that file lists servers, or the profile loads a plugin, Antigravity does not generate thread titles or branch names, so z3code uses another provider for them when one is ready.
- **Attachments**: Images go directly to the model; PDFs and text files load as documents; videos and other files pass a saved file path (supported videos go natively to Gemini models). Audio goes directly when your Antigravity version accepts audio input and the file is AAC, FLAC, MP3, M4A or MP4 audio, OGG, WAV, or WebM. Each audio file can be up to 20 MiB, and images, audio, and documents in one message share a 50 MiB limit. Audio that does not meet these limits passes a saved file path.

## Multiple accounts

Antigravity instances use separate profiles. Disabling an instance stops its sessions and keeps its profile and history.

## Troubleshooting

Select Antigravity in the project's model picker to load the instance’s models and thinking levels before sending a message. If the CLI asks you to sign in, sign in from a terminal on the same workstation and reopen the picker.
