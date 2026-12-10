# z3code

z3code aims to be a small, local-only GUI for coding agents: one server process on your machine, a web UI in your browser, and the agent CLIs you already have signed in.

z3code is an unofficial fork based on the [T3 Code](https://github.com/pingdotgg/t3code) source code. It is not affiliated with, endorsed by, or maintained by T3 Tools, Inc.

## Status

Work in progress, with no release yet. The fork point is upstream commit `590b24ce`. Most of the code and documentation in this repository is still upstream's and still carries upstream's names. The [specification](docs/z3code/spec.md) lists the work that changes this, in order.

Until those work packages land, a build from this repository behaves like upstream: product analytics are on by default, and the sign-in, update-check and remote-connection code is still present. The [network audit](docs/z3code/network-audit.md) lists every such path. The properties below describe the goal, not the current code.

## What it is meant to be

- Nothing leaves the machine unless you point it somewhere. No accounts, no telemetry, no update checks.
- One long-lived process. Agent sessions hibernate when idle and resume on the next message.
- A short prompt and a short tool list for agents. Skills, plugins, MCP servers and secrets stay in each agent CLI's own configuration.
- Claude Code, Codex, OpenCode, Pi and Antigravity, plus any ACP agent started by a local command.

## Documents

| Document                                      | What it answers                                                                                                        |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| [Specification](docs/z3code/spec.md)          | What the fork removes and adds, and how each claim is checked                                                          |
| [Network audit](docs/z3code/network-audit.md) | Every outbound request, credential read and sign-in flow found in the upstream source, and what z3code does about each |
| [Removal map](docs/z3code/removal-map.md)     | Where each removed feature is registered in the code                                                                   |
| [Privacy guard](PRIVACY.md)                   | The checks every commit to this repository passes                                                                      |

## Licence

MIT, see [LICENSE](LICENSE). The licence covers the source code only. The T3 Code name, logos and icons belong to T3 Tools, Inc. and are being removed from this fork; see [TRADEMARK.md](TRADEMARK.md).
