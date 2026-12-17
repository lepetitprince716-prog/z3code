# z3code

Use one browser tab to work with coding agents on your own machines. Send a test run from your laptop to a workstation and read the result in the same thread.

<!-- Project and conversation screenshot -->

## Get started

[Download and verify the archive](docs/user/install.md#download-and-verify) or [build from source](docs/user/install.md#build-from-source). Portable builds include Node.js.

Run `./z3code serve` in the extracted folder. On Windows use `.\z3code.cmd serve`. Open the **Pairing URL** in your browser. Keep the link private and the terminal open. Stop with Ctrl+C.

Sign in with the CLI you use: Claude Code, Codex, OpenCode, Pi, Antigravity, Cursor through ACP or another local ACP agent. In z3code, add a project folder and choose an agent. You can also open a terminal without one.

## Working across machines

[Pair a workstation](docs/user/remote-access.md) to see its threads. With a task link, choose **Send to workstation…** in a thread's menu and write a brief. z3connect sends the brief, not your files. Each machine needs its own copy of the project.

[Switch providers](docs/user/portable-handoffs.md) mid-thread and the next agent sees earlier replies as quotes. On macOS and Linux, [start a long build as a job](docs/user/sessions.md) to keep it running through a server restart.

## What z3code promises

1. The server listens on loopback by default. It contacts only local services and destinations you choose. No z3code account, relay, analytics or update checks. Agents and shell commands have their own network access.
2. One server runs on each machine. It starts agents on demand and frees memory by hibernating idle sessions.
3. Each CLI owns its credentials, skills, plugins and MCP settings. z3code adds a short prompt and tool list.
4. We leave internal names alone to keep upstream fixes easy to merge.

[User guide](docs/user/README.md) · [Privacy](PRIVACY.md) · [Security](SECURITY.md) · [Contributing](CONTRIBUTING.md) · [Specification](docs/z3code/spec.md) · [Network audit](docs/z3code/network-audit.md)

## Licence

z3code is an unofficial fork of [T3 Code](https://github.com/pingdotgg/t3code). It is not affiliated with, endorsed by, or maintained by T3 Tools, Inc. The [MIT licence](LICENSE) covers source code, not the upstream [trademarks](TRADEMARK.md).
