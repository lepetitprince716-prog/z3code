# Scripts

Repository and package scripts are written in TypeScript with Effect and `effect/cli`, executed directly by the pinned Node runtime (`#!/usr/bin/env node`). Do not route around Effect with plain Node glue scripts.

## Rules

- **CLI parsing with `effect/cli`.** Define commands, flags, and positional args with `Command.make`, `Flag`, and `Argument` (validating values with `Flag.withSchema`). Do not hand-roll `process.argv` parsers or add third-party CLI parsers.
- **Platform services over raw Node built-ins.** Use Effect platform services—`FileSystem.FileSystem`, `Path.Path`, `ChildProcess` / `ChildProcessSpawner`, `Config`, `Console`, and `HttpClient`—provided via `@effect/platform-node/NodeServices`. Do not import `node:fs`, `node:child_process`, or read `process.env` directly, and do not suppress `nodeBuiltinImport` unless an external API genuinely requires it (with an explicit `-- <reason>` comment).
- **Scoped resources and typed errors.** Follow [Effect services](./02_effect-services.md): subpath namespace imports (`import * as Effect from "effect/Effect"`), `Schema.TaggedError` for failures, `Effect.fn("...")` for reusable steps, and `Effect.scoped` (such as `fs.makeTempDirectoryScoped`) so temporary directories and child processes always clean up.
- **Importable and testable entrypoints.** Export the core Effect functions and guard CLI execution behind `if (import.meta.main)`:

  ```ts
  if (import.meta.main) {
    Command.run(command, { version: "0.0.0" }).pipe(
      Effect.provide(NodeServices.layer),
      NodeRuntime.runMain,
    );
  }
  ```

- **References:** [`scripts/check-changed.ts`](../../scripts/check-changed.ts) and [`scripts/knip-check.ts`](../../scripts/knip-check.ts).

## Exceptions

Thin bootstrap scripts that run before dependencies exist (such as `scripts/setup-worktree.ts`) and e2e test files under `scripts/scenarios/` (which run under the `e2e` runner) do not use `effect/cli`.

The one-shot source checks (`scripts/check-removed-paths.ts`, `check-hosts.ts`, `check-programs.ts` and `check-dependencies.ts`) take no arguments, read files with synchronous Node APIs and print one line per problem. `check-hosts.ts` needs no installed dependencies; `check-programs.ts` needs the scripts package's `typescript-legacy`, and `check-dependencies.ts` reads the installed packages, so both run after `vp i`.

## When a source check is red

Each line names the place, what the check found and what to do. Remove the new host, program or dependency, or add it to the check's list file (`scripts/allowed-hosts.txt`, `scripts/allowed-programs.txt` or `scripts/allowed-dependencies.txt`) with a one-line reason an outside reader can follow; the header of each file gives its format. Delete an entry the check calls stale in the change that removed what it covered. Do not narrow a check's scope or matching to get it green: the checks report too much rather than miss something, and the list is where each case is reviewed.
