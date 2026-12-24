# Development

## First checkout

Use the Node.js and pnpm versions pinned in [package.json](../../package.json). Install the workspace dependencies from the repository root. The workspace includes Vite+ (`vp`).

```sh
pnpm install --frozen-lockfile
pnpm exec vp run dev --no-seed --home-dir .z3code
```

Open the pairing URL printed by the dev runner. The bare origin doesn't authenticate a new browser. Keep pairing links private. For a production build, follow [Install and run](../user/install.md).

The examples below assume `node_modules/.bin` is on your path. Otherwise, use `pnpm exec vp` in place of `vp`.

### Cloud machines

Run `bash scripts/cloud-setup.sh` in a fresh Linux cloud session. It installs the pinned Node.js through nvm and the locked dependencies, and links Node into `~/.local/bin`. The default network access of a Claude Code cloud environment is enough for it.

Claude Code runs no repository hooks in a Project's cloud threads, so [AGENTS.md](../../AGENTS.md) tells the agent to run the script. An environment needs no setup script of its own.

Two things are missing there. Playwright's Chromium comes from `cdn.playwright.dev`, which the default network access doesn't allow. Betterleaks isn't installed, and `pnpm install` in a clone without the [privacy hooks](05_privacy-guard.md#turn-it-on-in-a-new-clone) sets up the formatting hooks alone. Before committing, run `python3 -I -B tools/privacy/privacy_scan.py --identity --staged`. The secret scan then runs only in CI, after the push.

Three server tests fail there and pass in CI. Two make a folder read-only (`src/cli/theme.test.ts` and `src/storageCleanup.test.ts`), which doesn't stop a session that runs as root. The third expects an SSH push address (`src/vcs/GitVcsDriver.test.ts`), which the session's Git configuration rewrites to HTTPS.

## Running dev servers

- `vp run dev` starts the server and web app together. `dev:server` and `dev:web` run them separately. Read the actual ports from the dev runner. `Z3CODE_PORT_OFFSET` or `Z3CODE_DEV_INSTANCE` selects a different pair of ports.
- Use `--home-dir` to select a data directory. The server writes state under `userdata` there. Never point a dev server at your live data directory. With no explicit directory, a linked worktree defaults to `<worktree>/.z3code` even if `Z3CODE_HOME` is set. In a plain clone the default state directory is `~/.z3code/dev`.
- A linked worktree can seed its empty database from a read-only snapshot of `~/.z3code/userdata/statev2.sqlite` on first start if the source is at most 500 MiB. Use `--no-seed` or `Z3CODE_DEV_SEED=0` for an empty workspace. Use `vp run migrate-dev-db` for a manual refresh.
- Keep development on one origin. Vite proxies the API, WebSocket and authorization routes. Don't set `VITE_HTTP_URL` or `VITE_WS_URL`.
- The first start builds the optional process monitor with Cargo if available. Without Rust, development can continue without process metrics.
- `vp run profile:startup` records Node.js startup profiles in `.z3code/startup-profiles`.

### Replay provider

Choose **Replay (dev)** to test a turn without a model account. Its `showcase` scenario streams a plan, tool calls, an approval and a reply. Press Ctrl+Alt+Shift+R to open the picker. See [dev-replay-agent.ts](../../apps/server/scripts/dev-replay-agent.ts) to add a fixture.

### Reusable dev credential

Only use a reusable credential on a hostname where you trust every service. Cookies are shared across ports. Generate a random value with `openssl rand -hex 32` and set `Z3CODE_DEV_AUTH_TOKEN` in the checkout's ignored `.env` file. Restart the dev server and pair each browser profile once. Non-development servers ignore the setting. See [Environment authentication](../internals/04_environment-auth.md#reusable-dev-credential).

## Build a portable archive

Build on the machine type that will run the archive: macOS arm64, glibc Linux x64 or arm64, or Windows x64 (experimental). Start with a clean checkout, the pinned Node.js **binary distribution** including its `LICENSE`, pnpm, a Rust toolchain with Cargo, a C compiler and the system `tar` (GNU tar on Linux, bsdtar on macOS and Windows). Don't copy `node_modules` from another platform or omit optional dependencies.

```sh
pnpm install --frozen-lockfile
cargo fetch --locked --manifest-path native/resource-monitor/Cargo.toml
node scripts/package-portable.ts
node scripts/check-portable.ts
```

The [packager](../../scripts/package-portable.ts) builds the client and server, compiles the monitor with Cargo in frozen mode, and checks the staged runtime, native modules, monitor and CLI version. It writes a `.tar.gz` and a matching `.sha256` to `build/portable/` or the directory passed to `--output`. The archive includes Node, not Git or agent CLIs.

[check-portable.ts](../../scripts/check-portable.ts) verifies the checksum, extracts the archive outside the checkout and uses it with an empty home: file search, a terminal, pairing, a turn with the replay provider, and the same thread after a restart. The [Package workflow](../../.github/workflows/package.yml) runs both scripts for Linux x64 and Windows x64 on version tags and on request. Before distributing a build, also open it in a browser. Only distribute archives checked on their target platform.

## Checks

- Run `vp run check:changed` before pushing. For a removal, run the entire suite of each affected app as well.
- Iterate with `vp test run <files>`, `vp lint <files>` or `vp run --filter <package> typecheck`. Typechecking uses `effect-tsgo tsrs --noEmit`.
- Web tests named `*.browser.test.ts` or `*.browser.test.tsx` use Chromium. Unit tests run in Node.js. See the [testing guide](../internals/15_testing.md).
