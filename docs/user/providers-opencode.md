# OpenCode

Run OpenCode **1.14.19+** or **OpenCode 2.0.18+** in z3code. Install and authenticate OpenCode on the workstation, then enable it in **Settings → Providers** (see [provider setup](./README.md#agents)).

## OpenCode 1.x vs. 2.x

z3code detects your installed version automatically. OpenCode 1.x has **Limited support**.

- OpenCode 2 ships as a separate package (`@opencode/cli`, e.g. `npm install -g @opencode/cli`). Update the installed package from a terminal.
- Do not run 1.x and 2.x side by side on the same workstation. OpenCode 2 converts the shared database on first run. Existing 1.x threads continue on 2.x.

## Local server

z3code starts a local OpenCode server for your sessions.

## Compaction, approvals, and catalog refresh

- **Compaction**: Send `/compact` manually, or configure `compaction` (`auto`, `buffer`, `keep.tokens`) in `opencode.json` on OpenCode 2.
- **Approvals**: Follows [permission modes](./permission-modes.md); **Auto** behaves like **Supervised**. Reading `.env` / `.env.local` asks for approval in restricted modes (`.env.example` is allowed). **Allow for workspace** applies across all OpenCode sessions sharing that workspace. Use **Allow once** for a one-time approval.
- **Models and commands**: Select OpenCode in the project's model picker to see its models and variants before sending a message. Sessions also load commands and skills from the project's OpenCode configuration.
