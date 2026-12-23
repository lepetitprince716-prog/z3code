# z3code specification

z3code is a small GUI for coding agents that runs on the user's own machines, with no hosted service. It is an unofficial fork based on the [T3 Code](https://github.com/pingdotgg/t3code) source code (MIT). It keeps the multi-provider chat, terminal and orchestration core and removes the rest. z3code is not affiliated with, endorsed by, or maintained by T3 Tools, Inc. This document defines what the fork is, what it removes, what it adds, and how each claim is checked. Where it disagrees with older text elsewhere in the repository, this document wins.

The [work packages](#work-packages) define the acceptance criteria. For installation and features available in the current build, see the [user guide](../user/README.md).

Two reference documents sit next to it:

- [removal-map.md](removal-map.md) lists where each removed feature is registered in the code.
- [network-audit.md](network-audit.md) lists every outbound request, credential read and sign-in flow found in the upstream source, and what z3code does about each.

## What z3code promises

The promises are ranked. When two of them pull apart, the higher one wins.

1. Nothing leaves the machine unless the user points it somewhere. z3code has no accounts, no telemetry, no update checks and no hosted service. The z3code server process contacts loopback and the destinations the user added in its settings, among them the workstations it is linked to. Its web UI contacts the server that served the page and the workstations the user added.
2. It stays small. One long-lived process per machine. Agent sessions start on demand and are reclaimed when idle; a job runs until its command exits or is stopped.
3. Agents come first. What z3code adds to an agent's context is short, its tool list is short, and skills, plugins, MCP servers and secrets have exactly one home, which is not z3code.
4. Upstream stays mergeable where that is cheap. Removals are whole directories plus their registration points, and names that users never see are left alone.

## Shape

- A workstation is a machine the user runs agents on. Each one runs one Node server process, `z3code`, which serves the web UI and a WebSocket API on `127.0.0.1`, or on another address when it is started with `--host` or `--lan`.
- One page in the browser can connect to several workstations at once. The user pairs each one by hand; there is no relay and no server that stands in for the others.
- The UI runs in a browser the user already has. It can be installed as an app window. There is no Electron shell and no mobile client in this repository.
- Agents are the command-line tools the user has installed and signed in to: Claude Code, Codex, Cursor, OpenCode, Pi and Antigravity, plus any ACP agent defined by a local command.
- Each workstation keeps its state in its own `~/.z3code`.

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
| The server's connections to loopback addresses and unix sockets | always |
| The browser's connection to the z3code server it was loaded from | always |
| The browser's connections to the workstations the user added: their API, sockets and media | yes, and listed in Settings → Network |
| The server's connections to a workstation the user linked, so that this machine's agents can send work there | yes, only that workstation's addresses, and listed in Settings → Network |
| A host the user typed into a z3code setting (for example an OTLP collector or a translation endpoint) | yes, and listed in Settings → Network |
| Anything else | never |

Traffic that is not z3code's, by design: an agent CLI talking to its vendor while it runs a session the user started, `git` commands that the user or an agent runs, anything run in a terminal, and the browser the agent drives.

### What z3code never does

- It has no account, no sign-in and no hosted service.
- It sends no analytics, crash reports or feedback.
- It checks for no updates: not for itself, not for providers, models or CLIs. It downloads nothing at run time.
- It never reads, copies or forwards a provider's credentials and never calls a model vendor's API itself. Signing in to a provider or to an MCP server happens in that CLI, in a terminal. z3code relays no sign-in step, code or key.
- Outside a session it runs an agent CLI only to print its version. Opening a provider in the project model picker may start a short session with that CLI to list models and options, without sending a prompt. Startup and idle work do not start these sessions. There are no separate usage, quota or package manager lookups.
- It runs no `git` command that contacts a remote. Fetching, pulling, pushing and cloning submodules are left to the user and the agent.
- Its UI loads nothing from third parties: no remote favicons, fonts, scripts, images, audio or video. Remote media in agent output is shown as a link.
- While idle, its only network activity goes to the workstations the user added: keepalives on its connections, the one open request a server holds on a workstation for each dispatched task that has not returned, and reconnection attempts to a workstation that is offline, which back off until they come once every 5 minutes. The server and the page follow the same rule.
- It holds what a CLI reports about the signed-in account, such as an email address, in memory for display and writes it to no file or log.

### How it is enforced

1. Removal. The code paths are deleted, not switched off. Work package WP2 covers them, and the audit document lists each one.
2. A guard inside the server. It is loaded before anything else, in the main thread and in every worker thread, and hooks socket connection, UDP sockets and direct DNS queries, so it covers `fetch`, `node:http`, WebSocket clients and libraries alike. It checks the host before any DNS lookup, refuses everything that is not loopback or on the user's list, and records each refusal with its call site. Settings → Network shows the list, the refusals and the count of bytes z3code itself has sent off the machine.
3. No way around the list. For its own requests the server ignores proxy variables in its environment, because a local proxy would turn a loopback connection into a way out, and it ignores telemetry-export variables, because an address inherited from a shell is not one the user gave z3code. The programs it starts still receive both. Its HTTP client follows no redirects and adds no tracing headers.
4. A Content-Security-Policy on every HTML response that names no remote origin other than the workstations the user added. Scripts are same-origin, plus the inline boot scripts by hash and WebAssembly for the terminal and the highlighter. Inline styles are allowed, because the highlighter and the math renderer emit them. Connections are same-origin. Frames are same-origin or inline `data:` URLs. Images, media and fonts are same-origin or inline `data:` and `blob:` URLs. The workstations the user added are the one exception: their origins are allowed for connections, images and media in HTTP and WebSocket form, and for frames in HTTP form. No page may frame the app. An HTML file may be framed by its own workstation and by the page whose session opened it, as the [network audit](network-audit.md#html-files-in-a-frame) describes. The policy is fixed when the page loads, so the page reloads once after a workstation is added. A workstation answers its public descriptor and the pairing exchange from any origin. A session paired from a page accepts requests only from that page's origin. Link sessions, sessions paired from the command line and outside MCP clients send no origin and are not bound by this rule.
5. Checks in CI:
   - Hosts: every URL and host literal in z3code's own source must appear in a reviewed allowlist file with a one-line reason. A new host fails the build.
   - Programs: every program that z3code's own source can start is listed the same way. A new one fails the build.
   - Dependencies: run-time dependencies that can open sockets or load native code are listed with a reason. An addition fails the build.
   - Run time: the built server starts inside a network namespace whose only way out is an interface that counts packets, with the namespace's resolver pointing at a DNS receiver inside the namespace that answers every query with "no such name", and proxy variables pointing at a listener inside the namespace. It creates a project and a thread in a new worktree, runs a turn with the replay provider and idles for a minute. The test fails when any process in the namespace has sent a packet to that interface, sent a query to the DNS receiver or connected to the listener, on any connection the guard refused, and on any error. A second case, added by WP18, starts two servers in the namespace, pairs them, links one to the other at a non-loopback address, dispatches a task from one to the other and reads the result back. It fails on any connection other than loopback and the linked address, and checks that the guard refuses a private address nobody configured.

The guard cannot see child processes or native code. z3code starts only these programs: the agent CLIs; `git`, with no command that contacts a remote; shells and commands the user or an agent asks for, including a terminal's shell and the worktree layout command the user wrote; `bd` and `ego-browser`; z3code's own runtime for its helper processes, and its bundled resource monitor; the user's editor and the system's commands for opening files, folders and links; the system's tools that read the machine's name and model, memory, mounted disks and application icons; the tools that keep the machine awake; the user's login shell and, on macOS, `plutil` to read an installed app's version, `launchctl` to read `PATH`, and `xcrun` to find `git`; the system's tools for listing processes and listening ports and for stopping the process trees z3code started; small helpers such as `cat`, `stty`, `env` and `wslpath`; on Linux `systemd-run` and `systemctl`, which place agent sessions and jobs in their own groups; and on btrfs `chattr`, which turns off copy-on-write for the database directory. The development and build scripts also run developer tools such as `git`, `vp`, `pnpm`, Node, `cargo`, `openssl` and the end-to-end runner, and system tools that measure and stop the processes they start; one of them downloads Zig and clones Ghostty to build the terminal. The server never starts an installer, a package manager or a download tool on its own initiative. [scripts/allowed-programs.txt](../../scripts/allowed-programs.txt) gives the reason for each program, and the programs list, the dependency list and the run-time test cover what the guard cannot.

A user can watch the process directly: `lsof -i -a -p <pid>` on macOS and Linux shows every socket it holds.

## What is removed

Details and code locations are in [removal-map.md](removal-map.md).

| Work package | Removed | Why |
|---|---|---|
| WP1 | Electron shell, mobile clients, marketing site, hosted-service infrastructure, vendored reference repositories, release and install scripts, what is left of upstream's CI configuration, UI locales other than English and Simplified Chinese | Not part of a local server with a web UI |
| WP2 | Telemetry and feedback; the cloud account, relay, tunnels, guest links and prompt links; moving a thread between workstations, reading another workstation's thread through a link, and agents asking to link a machine; the service launcher and the helpers for Tailscale and SSH; self-update and release lookups; provider version checks, including those run through package managers, the remote model manifest and CLI installers; every path where the server uses a vendor credential, asks a CLI for usage or drives a sign-in, and the MCP gateway that depends on one; the option to use an OpenCode server at another address; the Cursor SDK, Muse, fx and Kiro providers and the ACP registry; cloud metadata probe; favicon services; remote media; theme marketplace; every `git` command that contacts a remote; managed policy | The network guarantee |
| WP3 | Pull requests and their background discovery and sync, issues, source-control host integrations, review, triage, milestones, workflows, the diff panel, git action buttons; rich document viewers, the file tree and the editor | Heavy code tools the agents already cover from the command line |
| WP4 | Speech, including read-aloud through the browser's own voices; device simulators; the built-in browser with its automation and downloads; HTML render; frames that show an MCP server's own interface; window snapshots | Replaced by ego lite or not needed |

Three things stay on purpose where upstream had more:

- Checkpoints still capture and restore. Each turn shows which files changed and by how many lines; there is no diff viewer.
- Files open in a minimal read-only viewer for text and images, or in the user's editor.
- Branch and worktree selection stays, because a new thread starts in its own worktree unless thin mode keeps it in the project's checkout. A new worktree starts from a local branch. Fetching, committing and pushing are the agent's job.

## What stays

- Orchestration: threads, turns, approvals, checkpoints, recovery after restart, delegation between providers and between workstations, context handoff when a thread changes provider.
- Workstations: one page connected to several servers the user paired, and links the user creates so that an agent on one workstation can dispatch work to another and get the result back.
- Providers: Claude Code, Codex, OpenCode, Pi and Antigravity. Cursor runs as a local ACP command. Other ACP agents are defined by a local command instead of a network registry.
- The built-in MCP server, slimmed.
- Terminal, projects, workspaces, worktrees.
- Authentication: one-time pairing links, sessions, proof-of-possession for direct remote clients.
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

The appended text keeps what an agent cannot discover alone: that it runs in z3code, how to write file links, that `delegate_task` exists, when it beats a native subagent and that it can send work to another workstation, the background-wait rule, the send-to-user rule, one line for the browser and one line for processes and jobs. Everything about pull requests, issues, devices, moving threads between machines, feedback and previews goes, each with the package that removes the feature. The workstation note (see Instruction files) counts toward these ceilings. A handoff card a thread receives adds at most 0.5 KB of envelope and a 2 KB brief, and the budget test measures it. A task delegated on the same workstation carries at most 1 KB of pointers to its sender's thread and checkout.

Tools for pull requests, issues, previews, devices, milestones, workflows, feedback, themes, moving a thread to another workstation and asking the user to link one are removed. The `environmentId` parameter, which names another workstation, stays only on the tools that dispatch work, read, wait on and message a thread, answer its questions, list projects and report capabilities.

Thread titles come from the first message, locally. Generated titles are optional: through the text endpoint when one is configured, or through a helper run of an agent CLI that starts without MCP servers, account connectors, skills or plugins.

### One home for skills, plugins, MCP servers and secrets

- A session loads the agent CLI's own user and project configuration: instruction files, skills, plugins, hooks and MCP servers. For Claude this is requested explicitly instead of being left to an SDK default.
- Connectors that come with the account a CLI is signed in to, such as Claude's account connectors and Codex's apps, count as that CLI's configuration. A session has them when the CLI loads them, and they are switched off in the CLI's own settings.
- z3code adds exactly one MCP server to a session: its own. Upstream's separate list of user MCP servers, the credentials stored for them and its sign-in gateway are removed.
- Upstream's list of disabled skills is removed as well. A skill is switched off in the CLI's own configuration.
- Settings shows, read-only, the MCP servers and skills each CLI will load and the file that defines each.
- Where a CLI can filter MCP servers by name, a thread can carry an allowlist, so a light thread does not start every server. Names only; the definitions stay in the CLI's configuration.
- z3code stores no user secrets. Upstream's tool that collects a secret from the user and keeps it for a day is removed. z3code keeps three signing keys of its own in `~/.z3code`, with owner-only permissions: for sessions, for outside agents that use its MCP server, and for asset links. For each link to another workstation it also keeps a key of its own and the token the other workstation issued when the user linked them, which is bound to that key. These are machine credentials, not user secrets. Where a setting needs a secret value, such as an endpoint's API key, it holds a reference: the name of an environment variable, or a command that prints the value. The reference is resolved at the moment of use, and the value is never logged, stored or sent to the UI. A CLI that needs an API key reads it from the environment z3code was started in.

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

With more than one workstation connected, the page also lists each file per workstation:

- Each tool's files are meant to be the same on every workstation. For each file the page shows, per workstation, whether it is the same, different, missing or offline, by content hash.
- Saving writes the file to every connected workstation that has the tool installed and where the page holds the saving permission. Where the copy there changed since it was read, the page shows the difference and asks before it overwrites. A workstation that was offline or lacked the permission shows the file as different afterwards, with one action to update it. There is no background sync and no merge.
- Each workstation has a workstation note: a few lines about that machine, such as what its hardware is for. z3code adds it after the runtime information of every session it starts there, for every tool, together with the name of the workstation. Apart from each tool's own instruction files, it is the only piece of agent-facing configuration text that z3code keeps. It has a size limit and counts toward the prompt budget.
- Skills, plugins and MCP server definitions are compared across workstations read-only, by name and hash. z3code does not copy them, because they carry scripts, machine paths and references to secrets. Each CLI signs in on each workstation by itself, and provider instances stay each workstation's own settings.

Tone, persona and formatting preferences are style; rules about the work are not. Three things keep one tool's style out of another:

1. A place for style. Where a CLI has its own mechanism, such as Claude Code's output styles, the page edits that. Elsewhere style sits in a marked block in that tool's own user-level file. Shared files and project files carry no style block.
2. A check. No tool's style text may appear in what another tool receives. The check runs when the page opens and on every save, and names the tools each style block reaches. A style shared between two tools on purpose is accepted once and then stays quiet.
3. Mixed threads. A thread can change provider, and one provider can delegate to another. z3code's own prompt text carries no tone. When it passes one model's words to another, it presents them as a quoted record attributed to the provider and model that wrote them, and for a handoff card also the workstation and thread, never as the reader's own earlier turns, and tells the reader to keep its own style. A delegated task and a handoff card ask for a plain result, because their reader is another agent.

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
- Each thread owns one task space, named after the thread. The name is derived from the thread's id, so z3code stores nothing for it and finds the space again by name after a restart, when ego lite reassigns space ids.
- Each call runs the agent's script in its own `ego-browser nodejs` process. The task space, its pages and their labels carry over between calls; the script's variables do not. ego lite offers no socket to connect to, and its long-lived `--session` runtime holds back a script's printed output until a later call.
- When the agent hands the space to the user, or the user takes it over, the thread shows that it is waiting in ego lite, with Continue. Continue sends the agent an ordinary message saying the user is done. This is not an error and is not retried. z3code never takes the space back itself; the agent's next script does, once the user says it may. The waiting state is read from the thread's own record of browser calls, so it survives a restart, and it ends with the user's next message or the agent's next browser call.
- For a thread that runs on another workstation, the user takes over in the browser on that workstation; seen from another machine, the thread shows only that it is waiting there.
- When a thread hibernates or is archived, z3code ends the task space, closes the pages the agent opened and keeps the ones the user adopted. A space the user holds at that moment is left to them. It deletes the screenshots it created.
- The thread's details list the task space's pages by title and address when the user asks for them. Pages are listed only while the agent controls the space, because reading them otherwise would take it from the user. ego lite's command line has no call that brings its window to the front, so z3code offers none.
- A link in chat opens in ego lite only when the user chooses Open in ego lite. It opens as a new page in the thread's task space, which is created if needed; while the user holds the space, nothing opens. The link is passed to the script as a string, never as code.
- Pages, Continue and Open in ego lite are offered only on the workstation the thread runs on. Reading pages never starts ego lite or creates a space.
- When ego lite is not installed, the tools are not offered and Settings says why. Each workstation states in its descriptor whether it offers the browser tools, so work that needs a browser can be sent to one that does.
- Everything specific to ego lite sits behind one interface in the server: whether the browser is installed, its runtime, a call against a thread's task space, the pages of that space, opening a link in it, the hand-off state and the usage guide. Another local browser can later be added as a second backend of that interface. A thread uses one backend, so agents keep the same two tools, and the program a new backend starts is added to the programs list under [How it is enforced](#how-it-is-enforced) like any other.

## Session lifecycle and processes

An agent session is a CLI process with children: MCP servers, shells, dev servers. Upstream unloads an idle session after two minutes, or thirty when the CLI cannot resume it, and loads it again on the next message. But it keeps a session for as long as the session holds a listening server or background work that would end with it. A thread with a forgotten dev server therefore keeps its CLI and every MCP server alive without limit. z3code replaces both rules with one threshold and one limit.

| State | Meaning |
|---|---|
| Active | A turn is running or waiting for an approval |
| Warm | The process is alive and idle |
| Hibernated | The process and its children are stopped; the thread resumes on the next message through the CLI's own session resume |

- A warm session hibernates after 24 hours idle, whatever it holds. The threshold is a setting.
- Under memory pressure, or when warm sessions exceed a limit (8 by default), z3code hibernates the least recently used sessions that have been idle for at least 30 minutes. It skips a session that holds a listening server or running background work. Both the limit and the pressure rule can be turned off in settings.
- Free memory now is one button. It names what it will stop, then hibernates every session that has been idle for at least 30 minutes, including those that hold a server, and stops orphaned children. It does not touch jobs.
- An active session, a session with a pending question and a pinned thread are never touched.
- Hibernation stops the process group that z3code started. A child is stopped only when its process id and start time match what was recorded at spawn. A process that has left that group, such as a job or a command the user detached with `setsid` or `systemd-run`, is never stopped. z3code never stops a process by name, path or environment marker.
- Each thread shows its process count and memory. Sampling runs only while that readout is visible.
- Agents get one tool, `processes`, which lists and stops processes in the calling thread's own tree and lists the thread's jobs apart from it, and one sentence in the prompt asking them to stop what they started once it is no longer needed. The tool is not loaded up front.
- Helper runs such as title generation start without MCP servers, account connectors, skills or plugins, one at a time.
- Nothing checks providers on a timer. Whether a CLI is installed, and which version it prints, is read when the provider page opens, when a session fails to start, and on request.

### Jobs

A job is a long command that must outlive the session that started it, such as a training run. Agents get two tools for it, `job_start` and `job_stop`, which are not loaded up front.

- `job_start` starts the command outside the session's process group. On Linux it also leaves the agent's resource slice, so the session's CPU, IO and memory limits do not apply to it. z3code records its process id, start time, thread, command, working directory and log file.
- A job survives hibernation, Free memory now and a server restart. After a restart z3code finds each job again by process id and start time; one it cannot find is marked lost and is never stopped.
- When a job exits, z3code queues a message to its thread with the exit code and the log file, on the same path scheduled tasks use, so a hibernated session resumes for it. z3code learns that a job exited without polling.
- Only the owning thread, through `job_stop`, or the user, from the interface, stops a job. Both go by the recorded process id and start time.

A session that started a job hibernates like any other session, and the job keeps running.

### Large workspaces

A project can hold hundreds of gigabytes of data or weights that are not in `.gitignore`. Each workstation can turn on thin mode for such a project. It is off by default.

| | Default | Thin mode |
|---|---|---|
| Checkpoints | All changes, untracked files included | Changes to tracked files only; restoring runs no `git clean` |
| Status | Reads untracked files | Leaves untracked files out |
| `@` path search | Indexes the whole tree on first search | Lists tracked files from the git index |
| Where a new thread works | An isolated worktree | The project's own checkout, where the data is |

z3code does not detect large workspaces on its own. When a checkpoint times out, the turn says so and names the setting. No timer walks a project's own checkout: the hourly storage check measures only the worktrees and scratch folders z3code created.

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

A task can also travel to another workstation on a handoff card (see Workstations). The task database stays on one workstation, its home, and the card carries only the task id. The home workstation's z3code writes a note to the task when the card leaves and when its result returns: where it went, which thread, and the first line of the result. Agents on other workstations do not touch the task database.

## Workstations

z3connect links workstations directly. It requires no account, hosted relay or central coordinator. Pairing gives a browser access to another workstation. A separate, one-way task link lets agents send work there.

A user with several machines adds each one as a workstation in Settings → Workstations: by its pairing link, with a name. The page pairs with each workstation directly and holds a session bound to a key that cannot be exported. The same page lists this machine's own pairing link and the sessions paired to it, and removing a workstation ends the session there.

- The sidebar shows the projects and threads of every connected workstation, grouped by repository. A workstation that goes offline shows its cached threads, and the page reconnects to it on its own, backing off until it tries once every 5 minutes; the others are not affected.
- Each workstation states in its public descriptor what it offers, including the browser tools and tasks, and its providers come with its server configuration.
- A key-bound session needs the browser's cryptography API, which a page has only in a secure context such as `http://127.0.0.1`. A page without it does not pair other workstations and says why, instead of falling back to a token that is not bound to a key.
- An address the user adds may be plain `http`, and the workstation's row then says that the connection is not encrypted. The server provides no TLS itself. On a local network the session stays bound to a key that never leaves the browser, so a captured token cannot be reused, but conversation content travels unencrypted, and someone on that network can read it or alter it on the way. The same holds for briefs and results sent over a link to such an address. An address inside a Tailscale or WireGuard network is encrypted by that tunnel; HTTPS needs a reverse proxy the user runs.
- The address comes from the pasted pairing link, scheme included.

### Links and dispatch

A link lets the agents on one workstation send work to another. The user creates it in Settings → Workstations. When the user adds a workstation, a link from this machine to it is created in the same step by default, and the user can untick it. A link has a direction and an access level, and either side can revoke it.

- A workstation makes or accepts links only after links are allowed in its own settings. When the page adding a workstation holds the permission on both workstations, it turns links on for both in the same step.
- A link's session is bound to a key that the sending workstation keeps, and every call proves possession of it, as a page's session does. Someone who captures only the token cannot use it.
- Every call over a link carries the calling agent's own permission mode, and the receiving workstation applies the narrower of that and the link's level. Work started over a link below full access may change only the threads that link started.
- The server opens connections to a workstation only when it is linked to it, and only to that workstation's addresses. A workstation that only the page was paired with is never contacted by the server.
- An agent dispatches with `delegate_task` and a workstation in its target. The other workstation starts an ordinary thread. The sending server follows it until the result returns: while the other workstation is offline it keeps retrying, backing off until it tries once every 5 minutes, and after a restart it picks up every dispatch still open. The result wakes the sending thread like a local delegated task.
- The same open request tells the sending server what the receiving thread waits on. A question wakes the sending thread once, and its agent may answer over the link within the link's access; otherwise the user answers on the other workstation. An approval shows in the task's status and wakes no one, as for a local task, and no agent can grant it.
- Moving a whole thread with its history to another workstation is not part of z3code. Code travels through git, by the agent.

### Handoff cards

A handoff card is the record of a dispatch or a handoff between workstations. A card comes from an agent that proposes a dispatch, or from the user, who chooses Send to workstation in a thread. Once sent it does not change; what happens later is appended as updates. Both workstations keep the card and its updates as events of their own threads, so a restart loses nothing.

| Field | Contents |
|---|---|
| Id | Made by the sending side; it names the card on both workstations |
| Created | When the card was sent |
| Kind | Dispatch, where the result returns to the sending thread, or handoff, where the work stays on the target |
| From | Workstation, thread, provider and model |
| To | Workstation and project; optionally the tool (a provider instance on that workstation), model and reasoning effort |
| Task | Optionally a task id and its home workstation |
| Brief | Goal, current state, decisions, blockers and next steps, together at most 2 KB |
| Pointers | Paths on a named workstation; z3code neither reads nor copies them |
| Refs | Repository and ref; the agent fetches code itself |

The agent on the target workstation writes updates with the `handoff_update` tool. An update carries a revision number, a status (running, blocked, returned, declined or cancelled), the workstation, thread, provider and model that wrote it, a note of at most 1 KB, and pointers and refs. The current workstation is the one that wrote the last update, or the target while there is no update yet. A card is done when the target agent sends `returned`, not when its turn ends: an agent that starts a job ends its turn and reports when the job exits.

- Delivery is at least once. The receiving side discards a card id it has seen and an update whose card and revision it has seen, so the result arrives exactly once.
- A project is matched by repository identity, the normalized remote address. A project without a remote is picked from the target's project list.
- In the thread, a card is a summary line, the target workstation and a Dispatch button. Expanded, it lets the user change the workstation, project, tool, model and reasoning effort; the choices come from the target's own provider list, cached when it is offline. Anything left unchanged uses the target's defaults.
- A card that has not been sent is a draft. It exists only in the sending thread and can be edited or discarded. When an agent proposes a dispatch, its tool returns at once with "waiting for the user", and the result later wakes the thread like any other.
- Settings → Workstations has Dispatch without asking, off by default, for all workstations or for one. With it on, a dispatch an agent proposes leaves without a click, and the only remaining limits are the link's access level and the agent's permission mode; the setting says so.
- With the page connected to both workstations, a card shows as one chain. Connected to one, the other side shows as a reference to a thread on a named workstation.

## Thinking translation

Optional and off by default. With the text endpoint configured, a thinking block can be translated on request or as it streams. The server makes the call through the guarded client, caches results by content hash, and starts no extra process.

## The interface

| Area | Contents |
|---|---|
| Sidebar | Projects and threads of every connected workstation; a Tasks entry that shows a count only when something waits on the user |
| Thread | Timeline, composer with provider and model, per-turn meters, changed-files summary, linked task, handoff cards |
| Side panel | Terminal, file viewer, browser pages, processes and jobs |
| Settings | General, Providers, Agents, Instructions, Network, Lifecycle, Tasks, Workstations, Keybindings, Appearance |

Removed from the interface: pull requests, issues, workflows, the diff panel, the embedded browser, devices, voice, snapshots, source-control settings, the account page, update prompts and the theme marketplace.

## Footprint

- With every session hibernated, exactly one z3code process runs and it has no children other than jobs.
- In a steady idle state nothing wakes more often than once a minute except connection keepalives, which include the open request a server holds on a workstation for each dispatch that has not returned. Reconnecting to an offline workstation is the only thing that starts out more often, and once it has backed off it tries no more than once every 5 minutes. There is no provider health polling, no git polling, no task polling, and no timer that walks a project's own checkout. Upstream's faster loops, among them heap sampling, directory probes, the scheduler tick, lease sweeps and process-table polling for idle sessions, become event-driven or slow down to that budget.
- The first measurement of idle memory, start-up time and build size is recorded in `docs/z3code/footprint.md`. After that a regression of more than ten percent fails the footprint check.

## Remote access and future clients

z3code ships no relay. Workstations reach each other directly: a server listens on a non-loopback address when started with `--host` or `--lan`, and clients pair with it once and hold proof-of-possession sessions. Two things are kept so that a self-hosted relay or a native client can be built later without changing the server:

- the wire contracts in `packages/contracts` and the shared client logic in `packages/client-runtime`;
- the points where upstream attached its relay, listed in [removal-map.md](removal-map.md).

## Work packages

The fork started by adding the privacy guard and these documents and by removing upstream's CI workflows. WP1 lands first and alone. WP2, WP3 and WP4 touch the same registration files, so each merges in the ones that landed before it and then lands itself. WP5 follows them, and WP6 follows WP5 because both rewrite the tool definitions. WP17 to WP21 build workstations on top: WP17 lets one page use several servers, WP18 lets agents send work between them, WP19 to WP21 add jobs, thin mode and instruction files across workstations. CI has no agent CLI, no ego lite, no `bd` and no second machine, so WP8 to WP13, WP16 to WP19 and WP21 are accepted on machines that have them, besides the parts of their checks that run in CI; their modules can be written earlier as new directories.

| Package | Scope | Depends on | Done when |
|---|---|---|---|
| WP1 | Whole-directory removals; upstream's logos, wordmark and icons replaced by a neutral mark; workspace, catalog and patch cleanup; a lean CI on GitHub-hosted runners (install, typecheck, lint, tests, build); a script that fails when a removed path reappears | None | CI is green on what remains; no upstream logo or icon is left in the tree |
| WP2 | Zero egress and no accounts; the guard, with the addresses of the user's links on its list; the policy header, the host, program and dependency lists, the run-time test; the key-bound session signer moved out of the removed cloud and relay code; loopback unless `--host` or `--lan` is given | WP1 | The four checks pass, the run-time test with its first case; the audit document marks every row; a direct pairing still yields a key-bound session; a server started without `--host` or `--lan` listens on loopback only |
| WP3 | Code tools | WP1 | Routes, tools and prompts for them are gone; checkpoints still restore |
| WP4 | Speech, devices, built-in browser | WP1 | No browser or model download path remains |
| WP5 | Rename: every user-visible name, the MCP server name, the tool names and the environment prefix | WP2–WP4 | A fresh start creates only `~/.z3code`; no upstream mark or name is visible; no `T3CODE_` variable is read |
| WP6 | Prompt and tool budget: shortening the prompt and tool text that remains after the removals, with the budget test counting all text and tools z3code adds, so the workstation note (WP21), and the card envelope and `handoff_update` (WP18), fall under the same ceilings when they arrive; `environmentId` only on the tools that keep it; local titles | WP5 | The budget test passes under the ceilings; a first message starts no title run unless generated titles are on |
| WP7 | README, contributor guide, security guide, user documentation, privacy page | WP5 | Documentation describes z3code only |
| WP8 | One home for configuration: remove the server's own MCP server list, its sign-in relay, the secrets stored for it and for providers, the tool that collects a secret from the user, secret providers and the disabled-skills list; keep only the signing keys and the link credentials; load each CLI's own configuration | WP5 | A Claude and a Codex session load the user's own skills and MCP servers with no z3code copy |
| WP9 | Claude Code Mode | WP5 | A session reports Code Mode active and completes a turn that calls a z3code tool from code |
| WP10 | ego lite bridge; `browser` in the descriptor's capabilities | WP4, WP5 | A thread opens a page, returns a screenshot inline, hands off and resumes |
| WP11 | Session lifecycle and processes, never stopping a process outside the session's group; provider status on demand | WP5 | A hibernated thread leaves no process behind and resumes with its history; a server with no session and no due task starts no CLI |
| WP12 | Meters | WP5 | Each meter matches a hand count on a recorded turn |
| WP13 | Tasks; `tasks` in the descriptor's capabilities | WP5 | Assign, block, release and close round-trip against a scratch beads database |
| WP14 | Thinking translation | WP5 | A block translates through a local endpoint and is served from cache the second time |
| WP15 | Idle timers: at most once a minute in a steady idle state, keepalives aside, with a dispatch's open request counted as a keepalive; retries toward an offline workstation backing off to once every 5 minutes; no timer that walks a project's own checkout; footprint measurement and check | WP11 | An idle server stays inside the wake-up budget, and its retry schedule toward an offline workstation settles at one attempt every 5 minutes; the numbers are recorded and the check runs in CI |
| WP16 | Instruction files page and style isolation | WP8 | The page matches what each installed CLI loads; the style check catches a planted leak; the eval case passes |
| WP17 | Workstations: the multi-server connection runtime, slimmed to direct routes; Settings → Workstations (add, name, remove, this machine's pairing link and sessions); the workstation list in server settings, read by the policy header and the Network page; sessions bound to the origin they were paired from; the page reading each workstation's capabilities from its descriptor; reconnection to an offline workstation backing off to once every 5 minutes; no pairing of other workstations from a page without the cryptography API | WP2, WP5 | One page connects to two servers; with one stopped, the other keeps working and the stopped one shows its cache; the policy header adds only the added origins; in CI, one client pairs with two servers started on loopback addresses and reads from each; in a Chromium browser, a page opened from `http://127.0.0.1` connects to a workstation at a plain `http` local-network address over HTTP and WebSocket |
| WP18 | Dispatch between workstations: links and remote delegation, slimmed; key-bound link sessions; links to plain `http` workstation addresses; the handoff card contract, `delegate_task` with a workstation target and `handoff_update`, the card in the thread with one-click dispatch and Send to workstation, the expanded choices and Dispatch without asking; attribution when a model reads a card; the task notes on the home workstation; the second case of the run-time test; eval cases | WP6, WP13, WP16, WP17 | A thread on one workstation dispatches to another; with the target offline and back and the sender restarted, the result arrives exactly once and wakes the thread; with Dispatch without asking off, a dispatch an agent proposes does not leave before the click; a call beyond a link's access is refused; a request with a link's token but no proof of its key is refused; the two-server case passes in CI, with a link to a non-loopback address inside the namespace, one task dispatched and its result read back, and the guard refusing a private address nobody configured; the budget test passes |
| WP19 | Jobs: `job_start`, `job_stop`, logs, finding jobs again after a restart, waking the thread on exit | WP11 | A job outlives hibernation and a server restart and wakes its thread when it exits; a process with the same name, working directory and environment as an agent's child, started outside z3code, survives hibernation, Free memory now, archiving the thread and a server restart |
| WP20 | Thin mode for large workspaces | WP3 | In thin mode a turn that writes an untracked file runs no git command that lists or adds untracked files, judged from the record of the commands it ran, and afterwards the repository's object database does not hold that file; the check runs in CI against a small repository |
| WP21 | Instruction files across workstations: the per-workstation view, saving to all with differences shown, the workstation note, the read-only comparison of skills and MCP servers | WP16, WP17 | After a save on one workstation the same file on another has the same hash; a workstation that was offline shows the file as different when it returns and updates in one action; the workstation note reaches every tool's session within the budget |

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
- Moving project files or data between workstations, background sync of any file, and copying skills, MCP server definitions, plugins or secrets between them. Choosing a workstation for a new thread by load is not part of z3code either: a thread starts where the user starts it.
- Mobile apps in this repository.
- Windows. The server may run there as upstream's did, but z3code is developed on macOS and tested on Linux. Workstations, jobs, process reclaim and thin mode are built for servers on macOS and Linux; a workstation running Windows is not covered.
