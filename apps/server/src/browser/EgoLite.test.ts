import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { ThreadId } from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import * as ServerConfig from "../config.ts";
import * as ProcessRunner from "../processRunner.ts";
import { BrowserBackend } from "./BrowserBackend.ts";
import * as EgoLite from "./EgoLite.ts";

const threadId = ThreadId.make("thread-browser");
const SCRIPT = 'await task.page("p1").goto("https://example.com");';

const output = (input: {
  readonly code?: number;
  readonly stderr?: string;
  readonly timedOut?: boolean;
}): ProcessRunner.ProcessRunOutput => ({
  stdout: "",
  stderr: input.stderr ?? "",
  code: ChildProcessSpawner.ExitCode(input.code ?? 0),
  timedOut: input.timedOut ?? false,
  stdoutTruncated: false,
  stderrTruncated: false,
  stdoutInvalidUtf8: false,
  stderrInvalidUtf8: false,
});

type Respond = (
  input: ProcessRunner.ProcessRunInput,
) => Effect.Effect<ProcessRunner.ProcessRunOutput, never, FileSystem.FileSystem | Path.Path>;

/** Runs `body` against ego lite with a process runner that answers `respond` and records each call. */
const withEgoLite = <A, E>(
  respond: Respond,
  body: (
    calls: ReadonlyArray<ProcessRunner.ProcessRunInput>,
  ) => Effect.Effect<
    A,
    E,
    BrowserBackend | FileSystem.FileSystem | Path.Path | ServerConfig.ServerConfig
  >,
) =>
  Effect.gen(function* () {
    const services = yield* Effect.context<FileSystem.FileSystem | Path.Path>();
    const calls: Array<ProcessRunner.ProcessRunInput> = [];
    const runner = ProcessRunner.ProcessRunner.of({
      run: (input) => {
        calls.push(input);
        return respond(input).pipe(Effect.provideContext(services));
      },
    });
    return yield* body(calls).pipe(
      Effect.provide(
        EgoLite.layer.pipe(
          Layer.provideMerge(
            Layer.mergeAll(
              Layer.succeed(ProcessRunner.ProcessRunner, runner),
              ServerConfig.layerTest(process.cwd(), { prefix: "t3-ego-lite-" }),
            ),
          ),
        ),
      ),
    );
  }).pipe(
    // No ego-browser on PATH, so starting up reads nothing through the runner.
    Effect.provideService(HostProcess.Environment, {}),
    Effect.provide(NodeServices.layer),
  );

const shotsFolder = (stdin: string | undefined) =>
  JSON.parse(/^const SHOTS = ("(?:[^"\\]|\\.)*");/.exec(stdin ?? "")?.[1] ?? '""') as string;

describe("EgoLite", () => {
  it.effect("runs the script in the thread's task space and returns the PNGs it saved", () =>
    withEgoLite(
      (input) =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const shots = shotsFolder(input.stdin);
          yield* fileSystem
            .writeFile(path.join(shots, "b.png"), new Uint8Array([2]))
            .pipe(Effect.orDie);
          yield* fileSystem
            .writeFile(path.join(shots, "a.png"), new Uint8Array([1]))
            .pipe(Effect.orDie);
          yield* fileSystem.writeFileString(path.join(shots, "notes.txt"), "x").pipe(Effect.orDie);
          return output({ stderr: 'loaded\n[7 "agent" ready: p1 "Example"]\n' });
        }),
      (calls) =>
        Effect.gen(function* () {
          const browser = yield* BrowserBackend;
          const result = yield* browser.runScript({ threadId, script: SCRIPT, timeoutMs: 5_000 });
          assert.deepStrictEqual(result, {
            _tag: "Completed",
            output: 'loaded\n[7 "agent" ready: p1 "Example"]\n',
            screenshots: [new Uint8Array([1]), new Uint8Array([2])],
          });
          const [call] = calls;
          assert.equal(call?.command, "ego-browser");
          assert.deepStrictEqual(call?.args, ["nodejs"]);
          const stdin = call?.stdin ?? "";
          // One prelude line, so the agent's line numbers stay its own.
          assert.isTrue(stdin.endsWith(` ${SCRIPT}`));
          assert.notInclude(stdin.slice(0, -SCRIPT.length), "\n");
          const names = [...stdin.matchAll(/(?:use|create)TaskSpace\("(z3code-[0-9a-f]{16})"\)/g)];
          assert.lengthOf(names, 2);
          assert.equal(names[0]?.[1], names[1]?.[1]);
          assert.include(stdin, 'error.error_code === "EGO_TASK_SPACE_NOT_FOUND"');
        }),
    ),
  );

  it.effect.each([
    {
      name: "the user took the space over",
      result: output({
        code: 1,
        stderr: "Error: Control of this task space is with the user\n    at [eval]:2",
      }),
      tag: "UserInControl",
    },
    {
      name: "the browser cannot be reached",
      result: output({ code: 5, stderr: "Failed to connect to ego_cli bootstrap" }),
      tag: "Unreachable",
    },
    {
      name: "the script threw",
      result: output({ code: 1, stderr: "Error: boom at [eval]:1" }),
      tag: "Failed",
    },
    { name: "the script ran too long", result: output({ timedOut: true }), tag: "TimedOut" },
  ])("reports $tag when $name", ({ result, tag }) =>
    withEgoLite(
      () => Effect.succeed(result),
      () =>
        Effect.gen(function* () {
          const browser = yield* BrowserBackend;
          const reported = yield* browser.runScript({ threadId, script: SCRIPT, timeoutMs: 5_000 });
          assert.equal(reported._tag, tag);
        }),
    ),
  );

  describe("ending a thread's task space", () => {
    const usedBefore = Effect.gen(function* () {
      const browser = yield* BrowserBackend;
      yield* browser.runScript({ threadId, script: SCRIPT, timeoutMs: 5_000 });
      const { browserDir } = yield* ServerConfig.ServerConfig;
      const fileSystem = yield* FileSystem.FileSystem;
      const [folder] = yield* fileSystem.readDirectory(browserDir);
      return (yield* Path.Path).join(browserDir, folder ?? "");
    });

    it.effect("does nothing for a thread that never used the browser", () =>
      withEgoLite(
        () => Effect.succeed(output({})),
        (calls) =>
          Effect.gen(function* () {
            yield* (yield* BrowserBackend).endTaskSpace(threadId);
            assert.lengthOf(calls, 0);
          }),
      ),
    );

    it.effect("leaves the browser alone when it is not running and deletes the screenshots", () =>
      withEgoLite(
        (input) => Effect.succeed(output({ code: input.command === "pgrep" ? 1 : 0 })),
        (calls) =>
          Effect.gen(function* () {
            const folder = yield* usedBefore;
            yield* (yield* BrowserBackend).endTaskSpace(threadId);
            assert.deepStrictEqual(
              calls.slice(1).map((call) => call.command),
              ["pgrep"],
            );
            assert.isFalse(yield* (yield* FileSystem.FileSystem).exists(folder));
          }),
      ),
    );

    it.effect("finishes the space in a running browser, keeping nothing of the agent's", () =>
      withEgoLite(
        () => Effect.succeed(output({})),
        (calls) =>
          Effect.gen(function* () {
            const folder = yield* usedBefore;
            yield* (yield* BrowserBackend).endTaskSpace(threadId);
            const [, probe, finish] = calls;
            assert.deepStrictEqual(probe?.args, ["-x", "ego lite"]);
            assert.equal(finish?.command, "ego-browser");
            const name = /useTaskSpace\("(z3code-[0-9a-f]{16})"\)/.exec(calls[0]?.stdin ?? "")?.[1];
            assert.include(finish?.stdin, `useTaskSpace("${name}")`);
            assert.include(finish?.stdin, "finish({ keep: [] })");
            assert.isFalse(yield* (yield* FileSystem.FileSystem).exists(folder));
          }),
      ),
    );

    it.effect("keeps the screenshots when the space could not be finished", () =>
      withEgoLite(
        (input) =>
          Effect.succeed(
            output({
              code: input.command === "ego-browser" && input.stdin?.includes("finish(") ? 1 : 0,
            }),
          ),
        () =>
          Effect.gen(function* () {
            const folder = yield* usedBefore;
            const exit = yield* (yield* BrowserBackend).endTaskSpace(threadId).pipe(Effect.exit);
            assert.isTrue(Exit.isFailure(exit));
            assert.isTrue(yield* (yield* FileSystem.FileSystem).exists(folder));
          }),
      ),
    );
  });
});
