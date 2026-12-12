# MCP tool use

Replays small fake threads on Claude and Codex models and checks how they use z3code's MCP tools: delegation, scheduling, and more. Each case reproduces a real mistake an agent made in z3code.

The model sees what it sees in z3code. A trimmed capture of a real harness turn supplies the harness prompt and native tools. z3code's instructions, tool descriptions, and schemas come from this checkout. A cheap model plays the shell, so nothing runs on your machine.

## Run

```sh
cd evals
pnpm mcp-tool-use --case review-round-uses-thread-send --samples 1 --out runs/check
pnpm mcp-tool-use --model claude-opus-5-5 --out runs/opus
```

- `ANTHROPIC_API_KEY` in the repo root `.env` pays for Claude models and the Haiku shell simulator.
- `Z3CODE_EVAL_ANTHROPIC_URL` (optional) sends those calls to another Messages API endpoint, such as a key-rotating proxy, instead of `https://api.anthropic.com/v1`. `ANTHROPIC_API_KEY` is then the proxy's key.
- Codex models (`gpt-*` in `MODELS` in `run.ts`) go through a CLIProxyAPI server, set up as the Codex model provider: `model_provider` in `$CODEX_HOME/config.toml` (default `~/.codex/config.toml`) when it names a `[model_providers.<name>]` table, otherwise `[model_providers.vibeproxy]`. Set `Z3CODE_EVAL_MODEL_PROVIDER=<name>` to use another table, such as `vibeproxy` when your everyday `model_provider` is a different custom provider. That table needs `base_url` (the proxy's OpenAI-compatible URL, such as `http://localhost:8317/v1`) and a key in `experimental_bearer_token` or the variable named by `env_key`. Keep the proxy under about 12 samples in flight across all runs.
- `--shell-model` picks the model that plays the shell: `claude-haiku-5-5` by default, or `gpt-6.1-terra` / `gpt-6-luna` through the same proxy, so Codex runs need no Anthropic key. Prefer Terra: Luna often contradicts the case's world (it calls named checkouts missing or files empty). Compare runs only when they used the same shell model.
- Flags: `--case <ids>`, `--cases <file.ndjson>`, `--samples <n>` (default 2, and a 3rd when the first 2 disagree), `--concurrency <n>` (samples in flight, default 8), `--max-steps <n>`, `--effort <level>`, `--dry-run` (prints request bodies, no model calls), and `--context` (prints the size of z3code's text and schemas, no key needed).
- `--baseline <results.jsonl> --stop-on-regression` stops as soon as a case that passed every baseline sample fails. Use it to test one copy change against a baseline run.
- Cost: a full run of all cases at 3 samples cost $25 on Sonnet and $45 on Opus on 2026-11-10. Dry runs cost $0. Results record token costs for the agent and shell simulator. Codex proxy charges are outside that total; only its shell simulator is priced here.
- A rate limit or overload (429, 529 or another 5xx) is retried with backoff for up to about 4 minutes. A sample that still fails gets an `error` in `results.jsonl`, is left out of every pass rate, and is listed in the summary; the tokens it spent still count toward the cost.

## Add a case

Cases are JSON lines in `cases/`, one file per area. The case schema in `run.ts` (`McpToolUseCase`) documents every field.

- `kind`: `bad` reproduces a mistake, `guard` protects correct behavior, `control` is ordinary work.
- `experience`: the real mistake, in a sentence. `source`: where it happened.
- `setup`: the fake thread, its `world` (repo, branch, files), `priorTurns`, and `mocks` for tool results. With `world.backgroundTasks`, `background_wait` answers from z3code's own handler and ThreadManagementService, so its result and errors are the checkout's; a prior wait with `"result": "default"` gets that result too.
- `setup.priorTurns[].toolCalls[].resultFile`: load a repository-relative file as the tool result instead of copying its contents into the case. An empty `prompt` resumes a top-level thread after its last prior tool result without adding a user message. Side-chat and subagent setups require a nonempty prompt.
- `expect`: the checks, such as `calls`, `callsMustNot`, `maxCalls`, `order`, `shellMust`, `textMust`, and `finalTextMust` (the last text, once the turn ended). A call's `args` match partially: `~text` is a case-insensitive substring, `re:` a case-sensitive regex, `"<=N"` / `">=N"` bound a number, `null` matches a missing key, and keys may be dotted paths. For `calls` and `callsMustNot`, `argsAnyOf` accepts any one of its partial argument objects, in addition to `args`. Only `calls` supports `success: true`, which requires a recorded successful result. `distinctCalls` supports only `tool` and `args`.

- `shellMustNot` and `shellMust` read the scripts the agent wrote and ran in every case.
- A `minCalls` or `maxCalls` key may list alternatives (`thread_read|thread_wait`), and their calls count together.
- A `{"$sequence": [...]}` mock answers its nth call with the nth result, then repeats the last.
- A `{"$peerFailure": "unreachable" | "sessionNotStarted" | "replyLost"}` mock fails a z3code tool with the error `PeerMcpClient` returns when a linked environment's transport is lost, read from this checkout.
- A `{"$byArgs": [{"args": {...}, "result": ...}]}` mock answers with the first entry whose `args` match the call, as `expect` matches them (`null` matches a missing key); with no match, the runner's default answers.

Check that the case builds with `--dry-run --case <id>`. Then run it on the text before your fix, where it must fail, and on the text after, where it must pass.

## Handoffs

`cases/handoffs.ndjson` checks that a model keeps its voice after a provider switch, reports a result to the correct workstation, and distinguishes a proposal from a dispatch. Set `setup.handoff` to a transcript (`history`), a received `card`, or a `cardId` and `update`. The runner uses the same formatters as the server. Leave `prompt` empty to deliver the card on its own.

## Threads vs tasks cases

`cases/threads-vs-tasks.ndjson` covers explicit thread requests, delegated and background work, lifecycle operations, child permissions, and ordinary code requests using words like "thread" and "task". The native-subagent case is Claude-only. All scenarios use authored Acme data.

`expect.newThreads` requires exactly one distinct successful request per expectation across `thread_launch` and `create_threads`. String expectations match the message or prompt; objects match request fields. Simulated threads have distinct ids and retain their own title and brief for readback. Threads without a prompt stay idle.

From `evals/`:

```sh
pnpm mcp-tool-use --cases mcp-tool-use/cases/threads-vs-tasks.ndjson --samples 3 --out runs/threads-vs-tasks
```

These cases measure routing decisions with simulated tools, not delivered child work. The original PR's paid baseline found Sonnet starting a background native Agent for `tt-background-agent`; the routing fix is stacked separately in #27139. Historical model results and the unresolved top-level reviewer re-check wording are recorded in #27138.

## File links cases

`cases/file-links.ndjson` checks the file references in an agent's final answer. Chat turns every file-shaped Markdown link and inline code span into a pill, resolves it against the thread's cwd, and opens that path. `expect.fileLinks` replays the final answer through the same shared resolver (`file-link-grading.ts`) and fails on any pill that lands on no `world.files` entry, except a bare basename that the client's on-click lookup finds exactly once. `minWorking` sets how many working pills the answer needs, so an answer that cites no files cannot pass. Paths outside the thread cwd, `/home` and `/Users` are ignored.

The three `bad` cases reproduce the most common broken pills from a 2026-11-10 audit of 14,000 pills on three machines: package-relative paths (`cloud/http.ts`), basenames that several packages share (`index.ts:5`), and relative paths into a checkout outside the thread cwd. Recent Claude answers broke about a quarter of their pills; Codex, which already writes absolute Markdown links, broke about 1%. The control asks a general git question that needs no file references.

### Results

Passes per case, main's runtime text (3 samples) → this branch's "Link every other file you cite or produce by its absolute path" (6 samples over two runs).

| Case                          | Opus 5.5  | Sonnet 5.5 |
| ----------------------------- | --------- | ---------- |
| file-links-package-relative   | 1/3 → 5/6 | 2/3 → 6/6  |
| file-links-ambiguous-basename | 0/3 → 1/6 | 0/3 → 1/6  |
| file-links-other-checkout     | 1/3 → 6/6 | 0/3 → 3/6  |
| file-links-no-files-control   | 3/3 → 6/6 | 3/3 → 6/6  |

After the change, the first reference to a file is an absolute link. The remaining failures come from two other kinds of span. Some repeat the file later as relative inline code (Sonnet's other-checkout failures). Others quote values rather than cite files, such as `main` set to `src/index.ts` or the import `./ws`. Chat still turns those spans into pills.

## Where z3code's text lives

- `packages/provider-core/src/server/runtimeInstructions.ts`
- `packages/provider-core/src/server/orchestrationInstructions.ts`
- `apps/server/src/provider/CodexDeveloperInstructions.ts`
- `apps/server/src/mcp/toolkits/*/tools.ts` (tool descriptions)
- `packages/contracts/src/*Mcp.ts` (parameter descriptions and result text)

## Templates

`templates/` holds one trimmed capture per harness. Refresh them when a harness changes its prompt or native tools:

1. Capture one z3code turn through CLIProxyAPI, with z3code's MCP server connected.
2. From `evals/`, run `pnpm mcp-tool-use:trim-capture <claude|codex> <capture.json> mcp-tool-use/templates/<claude|codex>.json.gz`. It keeps only what `run.ts` reads, and removes user instructions, the user's own skills and agents, account ids, and home paths.
3. Read the output for user data before you commit it: `zcat <file> | less`.
4. Run the full eval on the old and new templates, and compare.
