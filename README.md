# z3code

Run coding agents on your own machines and follow all of them in one browser tab.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/conversation-dark.webp">
  <img alt="A list of threads, each with its project and state. Two of them wait for the reader. Beside it an agent's answer with a table of measurements and the files it changed." src="docs/images/conversation-light.webp">
</picture>

z3code drives the agent CLIs you already use: Claude Code, Codex, OpenCode, Pi, Antigravity, Cursor through ACP, or another local ACP agent. You sign in with the CLI. Its credentials, skills and MCP servers stay where they are. There is no z3code account.

## Get started

[Download a build](docs/user/install.md#download-and-verify) and run `./z3code serve` in the extracted folder, or `.\z3code.cmd serve` on Windows. Builds include Node.js. You can also [build from source](docs/user/install.md#build-from-source).

Open the **Pairing URL** it prints. Keep that link private and the terminal open. Add a project folder, choose an agent and say what you want done.

## Your turn

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/your-turn-dark.webp">
  <img align="right" width="420" alt="A window titled Your turn. It holds a question with three answers and a command with the buttons Decline and Approve." src="docs/images/your-turn-light.webp">
</picture>

Agents stop when they need an approval or an answer. The orange count above the list says how many are waiting. Open it to read each command and decide, without leaving the thread you are in.

In Chrome and Edge the same list can float in a small window above your editor. It works on a phone too.

[Threads and states](docs/user/thread-sidebar.md) · [Permission modes](docs/user/permission-modes.md)

<br clear="right">

## Several machines

[Pair a workstation](docs/user/remote-access.md) and its threads join your list. With a task link, **Send to workstation…** passes a brief to an agent there and brings the result back to the thread it came from. It sends the brief, not your files.

You can [switch agents](docs/user/portable-handoffs.md) in the middle of a thread. The next one reads earlier replies as quotes. On macOS and Linux a long build can run as a [job](docs/user/sessions.md) that survives a restart of the server.

## What z3code promises

1. **Nothing leaves your machine unasked.** The server listens on loopback by default and contacts only local services and destinations you choose. No relay, analytics or update checks. Agents and shell commands have their own network access.
2. **It stays small.** One server per machine. Agents start when you send work, and idle ones are put to sleep.
3. **Agents come first.** Each CLI keeps its own configuration. z3code adds a short prompt and a short list of tools.
4. **Upstream stays close.** Internal names are left alone so fixes from T3 Code are easy to take over.

[User guide](docs/user/README.md) · [Privacy](PRIVACY.md) · [Security](SECURITY.md) · [Contributing](CONTRIBUTING.md) · [Specification](docs/z3code/spec.md) · [Network audit](docs/z3code/network-audit.md)

## Licence

z3code is an unofficial fork of [T3 Code](https://github.com/pingdotgg/t3code). It is not affiliated with, endorsed by, or maintained by T3 Tools, Inc. The [MIT licence](LICENSE) covers source code, not the upstream [trademarks](TRADEMARK.md).
