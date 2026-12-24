# Working on z3code

Read the [specification](docs/z3code/spec.md) first. Its rules apply to every change. z3code is an unofficial fork of T3 Code. It has a Node.js server, a web client and a command line. No hosted service is required.

## Repository rules

- Pull requests MUST target `z3code` in this repository. Never send a pull request or issue about this fork to upstream. Check `git remote get-url origin` before using a forge CLI.
- Push a topic branch and open the pull request yourself. Merge your own pull request into `z3code` from a local clone once every check, including Privacy, passes on its latest commit and no review finding is left open. Don't wait for a person, and don't push to `z3code` in any other way. Never force-push. Update a published branch by merging `z3code` into it.
- Changes to `.github/`, `tools/privacy/` or `.githooks/` and any upstream merge still MUST wait for the repository owner's review before landing.
- Everything in the repository is public. Enable the hooks described in the [privacy guard guide](docs/operations/05_privacy-guard.md). Keep private paths, hosts, accounts and credentials out of code, fixtures, logs and pull requests.
- A removal MUST delete the path, its settings, prompt text, registrations and feature-specific tests. Leave no flag, empty implementation or error stub. Where the [removal map](docs/z3code/removal-map.md) and source disagree, correct the map in the same change.
- Never edit a migration. Preserve decoding of stored events and compatibility with existing clients. Never weaken a remaining test to make it pass.

## Product constraints

- Start agents on demand. Don't add provider probes, repository scans or model requests to startup. Idle work, retries and process counts have [budgets](docs/z3code/spec.md#footprint).
- The server accepts local connections by default. Direct workstation routes are explicit. The page and the server have separate destination policies. Check both when changing a link, asset or export. Read the [network audit](docs/z3code/network-audit.md) before adding a destination, executable or dependency.
- Agent configuration belongs to each CLI. Don't build a second store for skills, plugins, MCP definitions or provider credentials. Keep prompts and tool definitions within the [agent budget](docs/z3code/spec.md#a-short-prompt-and-a-short-tool-list).
- Check web, server and CLI entry points, including Settings, keybindings and the command palette where relevant. Consider local and paired clients, different permissions, multiple workstations and reconnection. Include a way to undo or stop an action and make its current state visible.
- Consider every provider. A provider that can't perform an action should not advertise it. Reuse the same service for UI requests, MCP tools and scheduled work where applicable.
- Localize visible copy in English and Simplified Chinese. Run the web package's `i18n:generate` and the root `i18n:check` tasks.

## Implementation

Keep orchestration independent of provider quirks. Put those at the adapter boundary. Prefer inferred types to `any`. Comment only on constraints or reasons the code can't express.

- `apps/server` owns orchestration, providers and checkpoints. Write Effect services with named `Effect.fn` operations and thin transports.
- `packages/contracts` owns wire schemas and small derived helpers. `packages/shared` owns shared utilities, with subpath exports rather than a barrel.
- `packages/client-runtime` owns client connections, state and commands. Use `createEnvironmentRpcCommand`, register protected methods in `CLIENT_GUARDED_RPC_SCOPES` and gate controls with `permissionAtom`. The server still enforces permissions. Keep raw clients in `rpc/`.
- `apps/web` owns the browser UI. Use existing UI primitives rather than restyling them. Derive values in render and act in handlers. Effects synchronize with external systems. Explain any state synchronization as required by the lint rule. Avoid continuous repaints.

Read the relevant [internal guides](docs/README.md#architecture-and-constraints) before editing an area. Read [SECURITY.md](SECURITY.md) before investigating an access problem or adding a safeguard.

## Development and verification

1. Follow [Development](docs/operations/00_development.md). On a fresh cloud machine, run `bash scripts/cloud-setup.sh` first. Do not run concurrent installs in a checkout. Use an isolated data directory and scratch projects. Never open a live database for writing or symlink it into a test directory.
2. Start servers from your own shell. Stop only a process you started and tracked. Never kill by name or path. Never bake `VITE_HTTP_URL` or `VITE_WS_URL` into a development bundle. The Vite proxy keeps the browser on one origin.
3. Iterate with `vp test run <files>` and the affected package's `vp run typecheck`. Run `vp run check:changed` before pushing. CI owns repository-wide checks unless requested otherwise.
4. Before pushing a removal, run each affected app's full suite. `vp run --filter @t3tools/web test` includes both unit and Chromium tests. The server suite runs from `apps/server` with `vp test run`. Nearby tests alone miss callers in other directories.
5. Cover new behavior with a regression test. Extend an existing case when possible. Follow the [testing guide](docs/internals/15_testing.md) for asynchronous work, browser tests and scenarios. When changing model-facing text, read [evals/README.md](evals/README.md) and run the applicable evaluations. Add a failing case for a model behavior bug.
6. Verify visible changes in a real browser with the [app testing skill](.agents/skills/test-z3code-app/SKILL.md). Use **Replay (dev)** unless the feature depends on an actual provider. Inspect layout and interaction as well as the final state.
7. Keep one problem per pull request. Use a conventional title. Explain the problem, solution and verification. Include before and after images for UI changes or a short video for motion, outside the source tree. Follow [CONTRIBUTING.md](CONTRIBUTING.md).

## Documentation

Write repository text in English for its readers. Keep user instructions in `docs/user/`, operations in `docs/operations/` and durable design constraints in `docs/internals/`. Update existing explanations instead of adding change logs to them. Link to source for implementation detail. Do not commit scratch notes, work plans or pull-request evidence.
