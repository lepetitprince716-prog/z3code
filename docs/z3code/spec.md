# z3code specification

z3code is a small, local-only GUI for coding agents. It is an unofficial fork based on the [T3 Code](https://github.com/pingdotgg/t3code) source code (MIT). It keeps the multi-provider chat, terminal and orchestration core and removes the rest. z3code is not affiliated with, endorsed by, or maintained by T3 Tools, Inc. This document defines what the fork is, what it removes, what it adds, and how each claim is checked. Where it disagrees with older text elsewhere in the repository, this document wins.

This document describes the goal. Until the packages under [Work packages](#work-packages) land, the code in this repository is still upstream's and behaves like upstream.

Two reference documents sit next to it:

- [removal-map.md](removal-map.md) lists where each removed feature is registered in the code.
- [network-audit.md](network-audit.md) lists every outbound request, credential read and sign-in flow found in the upstream source, and what z3code does about each.

## What z3code promises

The promises are ranked. When two of them pull apart, the higher one wins.

1. Nothing leaves the machine unless the user points it somewhere. z3code has no accounts, no telemetry, no update checks and no hosted service. The z3code process contacts loopback only, plus destinations the user has typed into its settings.
2. It stays small. One long-lived process; everything else starts on demand and is reclaimed when idle.
3. Agents come first. What z3code adds to an agent's context is short, its tool list is short, and skills, plugins, MCP servers and secrets have exactly one home, which is not z3code.
4. Upstream stays mergeable where that is cheap. Removals are whole directories plus their registration points, and names that users never see are left alone.

## Shape

- One Node server process, `z3code`, serves the web UI and a WebSocket API on `127.0.0.1`.
- The UI runs in a browser the user already has. It can be installed as an app window. There is no Electron shell and no mobile client in this repository.
- Agents are the command-line tools the user has installed and signed in to: Claude Code, Codex, OpenCode, Pi and Antigravity, plus any ACP agent defined by a local command.
- State lives in `~/.z3code`.

## Identity

| Thing | Upstream | z3code |
|---|---|---|
| Product name | T3 Code | z3code |
| Command | `t3` | `z3code` |
| State directory | `~/.t3` | `~/.z3code`, overridden by `Z3CODE_HOME` |
| Environment prefix | `T3CODE_` | `Z3CODE_` |
| Default port | 3773 | 3737 |
| Project file | `t3.json` | `z3code.json`; `t3.json` is read when it is the only one present |
| MCP server name seen by agents | `t3-code` | `z3code`; tools lose the `t3_` prefix |
| Package scope and internal service ids | `@t3tools/*`, `t3/...` | unchanged |
| Logos, wordmark, icons | T3 marks | a neutral mark; no upstream marks anywhere |

z3code never reads `~/.t3` or any `T3CODE_*` variable, so an existing T3 Code install is untouched and the two can run side by side.

## The network guarantee

### What counts

z3code's own traffic is any socket opened by the z3code server process, any request made by the web UI in the browser, and whatever a program sends because z3code started it for a purpose of its own rather than for a session or a command the user asked for.

| Destination | Allowed |
|---|---|
| Loopback addresses and unix sockets | always |
| The browser's connection to the z3code server it was loaded from | always |
| A host the user typed into a z3code setting (for example an OTLP collector or a translation endpoint) | yes, and listed in Settings → Network |
| Anything else | never |

Traffic that is not z3code's, by design: an agent CLI talking to its vendor while it runs a session the user started, `git` commands that the user or an agent runs, anything run in a terminal, and the browser the agent drives.

### What z3code never does

- It has no account, no sign-in and no hosted service.
- It sends no analytics, crash reports or feedback.
- It checks for no updates: not for itself, not for providers, models or CLIs. It downloads nothing at run time.
- It never reads, copies or forwards a provider's credentials and never calls a model vendor's API itself. Signing in to a provider or to an MCP server happens in that CLI, in a terminal. z3code relays no sign-in step, code or key.
- It asks an agent CLI for nothing outside a session: no usage or quota lookup, no model catalogue refresh, no version query through a package manager. Outside a session it runs a CLI only to print its version. Model lists come from a list that ships with z3code and from what sessions report.
- It runs no `git` command that contacts a remote. Fetching, pulling, pushing and cloning submodules are left to the user and the agent.
- Its UI loads nothing from third parties: no remote favicons, fonts, scripts, images, audio or video. Remote media in agent output is shown as a link.
- It does no periodic network activity while idle.
- It holds what a CLI reports about the signed-in account, such as an email address, in memory for display and writes it to no file or log.

### How it is enforced

1. Removal. The code paths are deleted, not switched off. Work package WP2 covers them, and the audit document lists each one.
2. A guard inside the server. It is loaded before anything else, in the main thread and in every worker thread, and hooks socket connection, UDP sockets and direct DNS queries, so it covers `fetch`, `node:http`, WebSocket clients and libraries alike. It checks the host before any DNS lookup, refuses everything that is not loopback or on the user's list, and records each refusal with its call site. Settings → Network shows the list, the refusals and the count of bytes z3code itself has sent off the machine.
3. No way around the list. For its own requests the server ignores proxy variables in its environment, because a local proxy would turn a loopback connection into a way out, and it ignores telemetry-export variables, because an address inherited from a shell is not one the user gave z3code. The programs it starts still receive both. Its HTTP client follows no redirects and adds no tracing headers.
4. A Content-Security-Policy on every HTML response that names no remote origin. Scripts are same-origin, plus the inline boot scripts by hash and WebAssembly for the terminal and the highlighter. Inline styles are allowed, because the highlighter and the math renderer emit them. Connections and frames are same-origin. Images, media and fonts are same-origin or inline `data:` and `blob:` URLs. A remote z3code server that the user adds is the one exception: its origin is allowed for connections and media. Cross-origin API access is limited to origins the user configures.
5. Checks in CI:
   - Hosts: every URL and host literal in z3code's own source must appear in a reviewed allowlist file with a one-line reason. A new host fails the build.
   - Programs: every program that z3code's own source can start is listed the same way. A new one fails the build.
   - Dependencies: run-time dependencies that can open sockets or load native code are listed with a reason. An addition fails the build.
   - Run time: the built server starts inside a network namespace whose only way out is an interface that counts packets, with proxy variables pointing at a listener inside the namespace. It creates a project and a thread in a new worktree, runs a turn with the replay provider and idles for a minute. The test fails when any process in the namespace has sent a packet to that interface or connected to the listener, on any connection the guard refused, and on any error.

The guard cannot see child processes or native code. z3code starts only these programs: the agent CLIs, `git`, shells and commands the user or an agent asks for, `bd`, `ego-browser`, and the system's own tools for listing processes and listening ports. It never starts an installer, a package manager or a download tool on its own initiative. The programs list, the dependency list and the run-time test cover what the guard cannot.

A user can watch the process directly: `lsof -i -a -p <pid>` on macOS and Linux shows every socket it holds.

## What is removed

Details and code locations are in [removal-map.md](removal-map.md).

| Work package | Removed | Why |
|---|---|---|
| WP1 | Electron shell, mobile clients, marketing site, hosted-service infrastructure, vendored reference repositories, release and install scripts, what is left of upstream's CI configuration, UI locales other than English and Simplified Chinese | Not part of a local server with a web UI |
| WP2 | Telemetry and feedback; the cloud account, relay, tunnels, guest links and prompt links; peer links, thread transfer and remote delegation; the service launcher and the SSH and Tailscale helpers; self-update and release lookups; provider version checks, including those run through package managers, the remote model manifest and CLI installers; every path where the server uses a vendor credential, asks a CLI for usage or drives a sign-in; the option to use an OpenCode server at another address; the Cursor SDK, Muse, fx and Kiro providers and the ACP registry; cloud metadata probe; favicon services; remote media; theme marketplace; every `git` command that contacts a remote; managed policy | The network guarantee |
| WP3 | Pull requests and their background discovery and sync, issues, source-control host integrations, review, triage, milestones, workflows, the diff panel, git action buttons; rich document viewers, the file tree and the editor | Heavy code tools the agents already cover from the command line |
| WP4 | Speech, including read-aloud through the browser's own voices; device simulators; the built-in browser with its automation and downloads; HTML render; frames that show an MCP server's own interface; window snapshots | Replaced by ego lite or not needed |

Three things stay on purpose where upstream had more:

- Checkpoints still capture and restore. Each turn shows which files changed and by how many lines; there is no diff viewer.
- Files open in a minimal read-only viewer for text and images, or in the user's editor.
- Branch and worktree selection stays, because threads start in worktrees. A new worktree starts from a local branch. Fetching, committing and pushing are the agent's job.

## What stays

- Orchestration: threads, turns, approvals, checkpoints, recovery after restart, delegation between providers, context handoff when a thread changes provider.
- Providers: Claude Code, Codex, OpenCode, Pi, Antigravity. ACP support stays, with agents defined by a local command instead of a network registry.
- The built-in MCP server, slimmed.
- Terminal, projects, workspaces, worktrees.
- Local authentication: one-time pairing links, sessions, proof-of-possession for direct remote clients.
- Persistence, with every migration untouched and every stored event still decodable.
- Scheduled tasks, local only.
- Local logs and diagnostics. OTLP export only to an endpoint the user configures.
- Text generation through one OpenAI-compatible endpoint whose address the user types, used for optional generated titles and for thinking translation. Upstream's presets for vendor APIs are removed.

## What changes for agents

### A short prompt and a short tool list

Upstream's own budget file, `apps/server/src/provider/agentContextBudget.json`, records what is injected before the user's first message: 6.3 KB of appended system text for Claude, 7.9 KB of additional context for Codex, and a 64 KB manifest of MCP tools.

| Budget for a default thread | Upstream | z3code |
|---|---|---|
| Appended system text, Claude | 6.3 KB | at most 2 KB |
| Additional context, Codex | 7.9 KB | at most 2 KB |
| Tools loaded up front | 3 | at most 3 |
| Whole tool manifest | 64 KB | at most 20 KB |

The budget file holds the measured sizes. The budget test fails when a measured size differs from the file or exceeds its ceiling in this table, and it runs in CI.

The appended text keeps what an agent cannot discover alone: that it runs in z3code, how to write file links, that `delegate_task` exists and when it beats a native subagent, the background-wait rule, the send-to-user rule, one line for the browser and one line for processes. Everything about pull requests, issues, devices, remote environments, feedback and previews goes, each with the package that removes the feature.

Tools for pull requests, issues, previews, devices, milestones, workflows, feedback, themes, environment links and thread handoff between environments are removed, and so is the `environmentId` parameter on the rest.

Thread titles come from the first message, locally. Generated titles are optional: through the text endpoint when one is configured, or through a helper run of an agent CLI that starts without MCP servers, skills or plugins.

### One home for skills, plugins, MCP servers and secrets

- A session loads the agent CLI's own user and project configuration: instruction files, skills, plugins, hooks and MCP servers. For Claude this is requested explicitly instead of being left to an SDK default.
- z3code adds exactly one MCP server to a session: its own. Upstream's separate list of user MCP servers, the credentials stored for them and its sign-in gateway are removed.
- Upstream's list of disabled skills is removed as well. A skill is switched off in the CLI's own configuration.
- Settings shows, read-only, the MCP servers and skills each CLI will load and the file that defines each.
- Where a CLI can filter MCP servers by name, a thread can carry an allowlist, so a light thread does not start every server. Names only; the definitions stay in the CLI's configuration.
- z3code stores no user secrets. Upstream's tool that collects a secret from the user and keeps it for a day is removed. z3code keeps three signing keys of its own in `~/.z3code`, with owner-only permissions: for sessions, for outside agents that use its MCP server, and for asset links. Where a setting needs a secret value, such as an endpoint's API key, it holds a reference: the name of an environment variable, or a command that prints the value. The reference is resolved at the moment of use, and the value is never logged, stored or sent to the UI. A CLI that needs an API key reads it from the environment z3code was started in.

### Instruction files and each tool's voice

Every agent CLI reads its own instruction files: `AGENTS.md`, `CLAUDE.md`, `GEMINI.md` and their user-level counterparts. z3code gives them one page and keeps each tool's voice apart from the others.

Settings → Instructions lists every instruction file the installed CLIs load for the open project, at user level and project level, worked out from each CLI's loading rules.

| Column | Contents |
|---|---|
| Shared | Files that two or more tools load |
| One per tool | Files that only this tool loads, and its style |

- Files are edited in place. z3code keeps no copy of them, only the previous version of a file it overwrites, so an edit can be undone.
- For each tool the page shows what that tool receives: every file in load order with imports expanded, and the total size. A file that reaches a tool through a fallback, such as a CLI that reads another tool's file name or walks up parent directories, appears there like any other.
- Sharing uses each CLI's own mechanism: an import line or a configuration entry. z3code never copies text from one file into another. Where a CLI has no way to include a file, the page says so.
- The loading rules are written down per provider, with the CLI version they were checked against. Where a CLI reports what a session loaded, z3code compares the report with its prediction and shows a difference.
- Writes are limited to the locations those rules name. z3code refuses a path that resolves outside them, and refuses to overwrite a file that changed on disk after it was read.
- Saving needs a permission of its own, which a paired remote client does not have by default.

Tone, persona and formatting preferences are style; rules about the work are not. Three things keep one tool's style out of another:

1. A place for style. Where a CLI has its own mechanism, such as Claude Code's output styles, the page edits that. Elsewhere style sits in a marked block in that tool's own user-level file. Shared files and project files carry no style block.
2. A check. No tool's style text may appear in what another tool receives. The check runs when the page opens and on every save, and names the tools each style block reaches. A style shared between two tools on purpose is accepted once and then stays quiet.
3. Mixed threads. A thread can change provider, and one provider can delegate to another. z3code's own prompt text carries no tone. When it passes one model's words to another, it presents them as a quoted record attributed to the provider and model that wrote them, never as the reader's own earlier turns, and tells the reader to keep its own style. A delegated task asks for a plain result, because its reader is another agent.

The first two are deterministic. The third depends on model behaviour, so it is measured: an eval case hands a transcript with a strong persona to a different provider and fails when the persona shows up in the reply.

### Claude Code Mode

Claude Code Mode lets the model write code that calls its tools instead of calling them one at a time. It is experimental in the CLI and off by default in z3code.

When a Claude provider instance turns it on, z3code:

- passes the opt-in through the SDK's settings option, as the CLI requires for SDK-driven sessions;
- leaves the entrypoint variable as the SDK sets it;
- does not narrow the built-in tool set. Read-only and plan threads are expressed as permission modes instead;
- shows, from the session's first message, whether Code Mode is active or why the CLI refused it.

Whether a CLI version, model or account is eligible is the CLI's decision. z3code's own tools stay callable from generated code, and the timeline shows a Code call as the code and its result.

### The browser is ego lite

Agents get one set of browser tools, and the browser behind them is [ego lite](https://github.com/citrolabs/ego-lite), driven through its public command-line interface. z3code embeds no browser and downloads none.

- Two tools: `browser` runs a script against the thread's task space and returns text plus any screenshots as images; `browser_guide` returns the relevant part of ego lite's usage guide on request. Neither is loaded up front.
- Each thread owns one task space, named after the thread. z3code stores it together with the browser instance it belongs to, because space ids are reused after a browser restart.
- A long-lived runtime inside ego lite answers over a unix socket with owner-only permissions and a fixed set of operations. When it is gone, z3code starts it again; when that fails, it falls back to one process per call.
- When the agent hands a page to the user, the thread shows that it is waiting in ego lite, with a button to continue. This is not an error and is not retried.
- When a thread hibernates or is archived, z3code ends the task space, closes the pages the agent opened and keeps the ones the user adopted. It deletes the screenshots it created.
- The thread header lists the task space's pages by title and address and can bring ego lite to the front. Links in chat can open there.
- When ego lite is not installed, the tools are not offered and Settings says why.
- Everything specific to ego lite sits behind one interface in the server: whether the browser is installed, its runtime, a call against a thread's task space, the pages of that space, the hand-off state and the usage guide. Another local browser can later be added as a second backend of that interface. A thread uses one backend, so agents keep the same two tools, and the program a new backend starts is added to the programs list under [How it is enforced](#how-it-is-enforced) like any other.

## Session lifecycle and processes

An agent session is a CLI process with children: MCP servers, shells, dev servers. Upstream unloads an idle session after two minutes, or thirty when the CLI cannot resume it, and loads it again on the next message. But it keeps a session for as long as the session holds a listening server or background work that would end with it. A thread with a forgotten dev server therefore keeps its CLI and every MCP server alive without limit. z3code replaces both rules with one threshold and one limit.

| State | Meaning |
|---|---|
| Active | A turn is running or waiting for an approval |
| Warm | The process is alive and idle |
| Hibernated | The process and its children are stopped; the thread resumes on the next message through the CLI's own session resume |

- A warm session hibernates after 24 hours idle, whatever it holds. The threshold is a setting.
- Under memory pressure, or when warm sessions exceed a limit (8 by default), z3code hibernates the least recently used sessions that have been idle for at least 30 minutes. It skips a session that holds a listening server or running background work. Both the limit and the pressure rule can be turned off in settings.
- Free memory now is one button. It names what it will stop, then hibernates every session that has been idle for at least 30 minutes, including those that hold a server, and stops orphaned children.
- An active session, a session with a pending question and a pinned thread are never touched.
- Hibernation stops the process group that z3code started. A child is stopped only when its process id and start time match what was recorded at spawn.
- Each thread shows its process count and memory. Sampling runs only while that readout is visible.
- Agents get one tool, `processes`, which lists and stops processes in the calling thread's own tree, and one sentence in the prompt asking them to stop what they started once it is no longer needed. The tool is not loaded up front.
- Helper runs such as title generation start without MCP servers, skills or plugins, one at a time.
- Nothing checks providers on a timer. Whether a CLI is installed, and which version it prints, is read when the provider page opens, when a session fails to start, and on request.

## Meters

All of it is computed locally from what the agent CLIs report during a turn. z3code calls no vendor usage API, asks no CLI to look up usage or quota, and downloads no price table.

| Meter | Definition |
|---|---|
| Tokens | Input, output, cache read and cache write, per turn, per thread and per day |
| Time to first token | From sending the request to the first content delta |
| Output speed | Output tokens divided by the time from the first delta to the last |
| Cache hit rate | Cache-read tokens divided by all input tokens |
| Network | Bytes sent and received by a session's process tree, where the operating system exposes per-process counters; shown as unavailable elsewhere |
| z3code's own traffic | Bytes the guard let out to non-loopback hosts; zero unless the user configured a destination |

Cost estimates, when shown, use a price table that ships with z3code and display its date.

## Tasks

z3code can show and assign tasks from [beads](https://github.com/steveyegge/beads) through the `bd` command. It is off until a task directory is configured or the open project has its own beads database.

The panel is built to stay quiet:

- The default view shows one group, the tasks waiting on the user: blocked tasks, narrowed by a label filter when one is set (for example `wait:*`). Nothing else carries a count or a badge. With nothing waiting, the panel is empty.
- Waiting tasks that have not changed for a week fold into one collapsed line.
- Tasks ready to assign sit in a second, collapsed group that shows no count.
- There is no polling. The list refreshes when the panel opens, after z3code writes, and on request. Reads are cached, because `bd` can take seconds.

Assigning a task is one action: pick a provider and model, and z3code claims the task under an actor name built from a template, starts a thread with the task as its first message, and writes the thread reference back to the task. If the claim fails, no thread starts.

Afterwards z3code only covers what the agent did not do:

- An agent that closes or blocks its task through `bd` is left alone.
- When the thread stops for the user's answer and the task is still in progress, the task becomes blocked with the question's first line as its latest note.
- When the thread fails or is interrupted, the claim is released with a note.
- When the thread finishes and the task is still in progress, the thread header offers Close and Release. Closing is always the user's click.
- Deferring stale tasks in bulk is a button, never automatic. z3code never deletes tasks and never touches a task held by another actor.

Every write names its actor and is conditional on the task still being assigned to it.

## Thinking translation

Optional and off by default. With the text endpoint configured, a thinking block can be translated on request or as it streams. The server makes the call through the guarded client, caches results by content hash, and starts no extra process.

## The interface

| Area | Contents |
|---|---|
| Sidebar | Projects and threads; a Tasks entry that shows a count only when something waits on the user |
| Thread | Timeline, composer with provider and model, per-turn meters, changed-files summary, linked task |
| Side panel | Terminal, file viewer, browser pages, processes |
| Settings | General, Providers, Agents, Instructions, Network, Lifecycle, Tasks, Keybindings, Appearance |

Removed from the interface: pull requests, issues, workflows, the diff panel, the embedded browser, devices, voice, snapshots, source-control settings, the account and connection pages, update prompts and the theme marketplace.

## Footprint

- With every session hibernated, exactly one z3code process runs and it has no children.
- While idle, nothing wakes more often than once a minute apart from connection keepalives. There is no provider health polling, no git polling and no task polling. Upstream's faster loops, among them heap sampling, directory probes, the scheduler tick, lease sweeps and process-table polling for idle sessions, become event-driven or slow down to that budget.
- The first measurement of idle memory, start-up time and build size is recorded in `docs/z3code/footprint.md`. After that a regression of more than ten percent fails the footprint check.

## Remote access and future clients

z3code ships no relay. Three things are kept so that a self-hosted setup or a native client can be built later without changing the server:

- the wire contracts in `packages/contracts` and the shared client logic in `packages/client-runtime`;
- direct remote mode: the server can listen on a non-loopback address, with one-time pairing and proof-of-possession sessions;
- the points where upstream attached its relay, listed in [removal-map.md](removal-map.md).

## Work packages

The fork started by adding the privacy guard and these documents and by removing upstream's CI workflows. WP1 lands first and alone. WP2, WP3 and WP4 touch the same registration files, so each merges in the ones that landed before it and then lands itself. WP5 follows them, and WP6 follows WP5 because both rewrite the tool definitions. CI has no agent CLI, no ego lite and no `bd`, so WP8 to WP13 and WP16 are accepted on a machine that has them; their modules can be written earlier as new directories.

| Package | Scope | Depends on | Done when |
|---|---|---|---|
| WP1 | Whole-directory removals; upstream's logos, wordmark and icons replaced by a neutral mark; workspace, catalog and patch cleanup; a lean CI on GitHub-hosted runners (install, typecheck, lint, tests, build); a script that fails when a removed path reappears | — | CI is green on what remains; no upstream logo or icon is left in the tree |
| WP2 | Zero egress and no accounts; the guard, the policy header, the host, program and dependency lists, the run-time test | WP1 | The four checks pass and the audit document marks every row |
| WP3 | Code tools | WP1 | Routes, tools and prompts for them are gone; checkpoints still restore |
| WP4 | Speech, devices, built-in browser | WP1 | No browser or model download path remains |
| WP5 | Rename: every user-visible name, the MCP server name, the tool names and the environment prefix | WP2–WP4 | A fresh start creates only `~/.z3code`; no upstream mark or name is visible; no `T3CODE_` variable is read |
| WP6 | Prompt and tool budget: shortening the prompt and tool text that remains after the removals; local titles | WP5 | The budget test passes under the ceilings; a first message starts no title run unless generated titles are on |
| WP7 | README, contributor guide, security guide, user documentation, privacy page | WP5 | Documentation describes z3code only |
| WP8 | One home for configuration: remove the server's own MCP server list, its sign-in gateway and sign-in relay, the secrets stored for it and for providers, the tool that collects a secret from the user, secret providers and the disabled-skills list; load each CLI's own configuration | WP5 | A Claude and a Codex session load the user's own skills and MCP servers with no z3code copy |
| WP9 | Claude Code Mode | WP5 | A session reports Code Mode active and completes a turn that calls a z3code tool from code |
| WP10 | ego lite bridge | WP4, WP5 | A thread opens a page, returns a screenshot inline, hands off and resumes |
| WP11 | Session lifecycle and processes; provider status on demand | WP5 | A hibernated thread leaves no process behind and resumes with its history; a server with no session and no due task starts no CLI |
| WP12 | Meters | WP5 | Each meter matches a hand count on a recorded turn |
| WP13 | Tasks | WP5 | Assign, block, release and close round-trip against a scratch beads database |
| WP14 | Thinking translation | WP5 | A block translates through a local endpoint and is served from cache the second time |
| WP15 | Idle timers; footprint measurement and check | WP11 | An idle server stays inside the wake-up budget; the numbers are recorded and the check runs in CI |
| WP16 | Instruction files page and style isolation | WP8 | The page matches what each installed CLI loads; the style check catches a planted leak; the eval case passes |

Rules for every package:

- A removed feature's tests go with it. No remaining test is weakened to pass.
- A removed feature's prompt text and tool descriptions go in the package that removes the feature, not later in WP6.
- Migrations are never edited. Stored events stay decodable.
- New behaviour comes with a test that fails when the behaviour breaks.
- Text in the repository is English and written for outside readers. Commits use conventional titles in plain language.

## Merging upstream

`upstream` points at T3 Code and is fetch-only. Upstream is merged, not rebased, when a provider fix is worth having. After a merge, the removed-path script and the four network checks run, and the privacy guard's fork base moves forward as described in `PRIVACY.md`.

## Licence and attribution

z3code keeps the MIT licence and upstream's copyright notice; its own changes are released under the same licence. It is an unofficial fork based on the T3 Code source code, not affiliated with, endorsed by, or maintained by T3 Tools, Inc. Upstream's licence does not cover its names, logos or icons. z3code replaces the logos and icons in WP1 and the names in WP5. Until those land, files in this repository still carry them, and no build of z3code is published.

## Out of scope

- A hosted relay, accounts or sync.
- Mobile apps in this repository.
- Windows. The server may run there as upstream's did, but z3code is developed on macOS and tested on Linux.
