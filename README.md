# z3code

Run coding agents on your own computers and follow their work in one browser tab. Each workstation runs a Node.js server. It starts agents when you send work, keeps the conversation when a session hibernates, and can leave a long build running as a separate job.

Use the CLIs you already have: Claude Code, Codex, OpenCode, Pi, Antigravity, Cursor through ACP, or another local ACP agent. Sign in with the CLI. There is no z3code account.

## Run from source

Use Git, Node.js 26.14.0 and pnpm 12.26.0. From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm exec vp run build
node apps/server/dist/bin.mjs
```

Open the pairing link printed in the terminal if the browser doesn't open automatically. Add a project folder, choose an agent and send a message. To work without an agent, open a terminal in the project instead. Stop the server with Ctrl+C.

The server listens on loopback and stores its state in `~/.z3code` by default. Use `--base-dir` to keep a separate installation. [Installation and startup](docs/user/install.md) covers headless use and updates.

## Working with agents

- [Connect workstations](docs/user/remote-access.md) with **z3connect**. Pair directly, then send a brief to another workstation and get the result back in the original thread. You decide whether proposals need a click.
- [Switch models](docs/user/portable-handoffs.md) and pass earlier replies along as quotes from the original model. [Compare instructions](docs/user/instructions.md) across workstations while keeping local notes separate.
- [Follow a job](docs/user/sessions.md), see what a session is using, or free memory without stopping its jobs. On a Mac laptop, you can also choose to keep working with the lid closed.
- [Use ego lite](docs/user/ego-lite.md) for browser tasks and inline screenshots. [Connect a task database](docs/user/tasks.md) if you already use `bd`.
- [Track tokens and latency](docs/user/usage.md). Generated titles and [thinking translation](docs/user/text-generation.md) are opt-in.

## Network and privacy

The app has no hosted relay, product analytics or automatic update checks. The server can reach local services and the destinations you configure. Agents, terminal commands and the browser that an agent drives have their own network access. Read [Privacy](PRIVACY.md) and [Security](SECURITY.md) before granting access to another workstation.

[User guide](docs/user/README.md) · [Contributing](CONTRIBUTING.md) · [Specification](docs/z3code/spec.md) · [Network audit](docs/z3code/network-audit.md)

## Licence

z3code is an unofficial fork of [T3 Code](https://github.com/pingdotgg/t3code). It is not affiliated with, endorsed by, or maintained by T3 Tools, Inc. The [MIT licence](LICENSE) covers source code, not the upstream [trademarks](TRADEMARK.md).
