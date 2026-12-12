// @effect-diagnostics nodeBuiltinImport:off
import * as NodeCrypto from "node:crypto";

import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { ThreadId } from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { MCP_TOOL_RESULT_MAX_BYTES } from "@t3tools/shared/toolOutput";
import * as Duration from "effect/Duration";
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
const SPACE = `z3code-${NodeCrypto.createHash("sha256").update(threadId).digest("hex").slice(0, 16)}`;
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
  node: ProcessRunner.ProcessRunner["Service"],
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
    const node = yield* ProcessRunner.make();
    const calls: Array<ProcessRunner.ProcessRunInput> = [];
    const runner = ProcessRunner.ProcessRunner.of({
      run: (input) => {
        calls.push(input);
        return respond(input, node).pipe(Effect.provideContext(services));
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

type Ownership = "agent" | "user" | "agentDelegatedToUser";

/**
 * ego lite's SDK as its guide describes it; each call prints `sdk <call>`, the tab title is the
 * user's, and a script that ends normally prints the status line for the spaces it used.
 */
const syntheticSdk = (ownership: Ownership | undefined) => `{
  const spaces = ${JSON.stringify(ownership === undefined ? [] : [{ name: SPACE, ownership, recentTabTitles: ["Private tab"] }])};
  const record = (call) => console.log("sdk " + call);
  const find = (name) => spaces.find((space) => space.name === name);
  const states = new Map();
  let reported = false;
  process.on("beforeExit", () => {
    if (reported || states.size === 0) return;
    reported = true;
    console.log("[" + [...states].map(([name, state], index) => (index + 7) + " " + JSON.stringify(name) + " " + state + ': p1 "Example"').join("; ") + "]");
  });
  const page = (label) => ({ goto: async (url) => record("goto " + label + " " + JSON.stringify(url)) });
  const taskSpace = (name) => {
    states.set(name, "ready");
    return {
      name,
      page,
      newPage: async () => (record("newPage"), page("p2")),
      tabs: async () => (record("tabs"), [
        { page: {}, targetId: "anchor", title: "", url: "about:blank", active: false, openedBy: "agent" },
        { label: "p1", page: {}, targetId: "t1", title: "Example", url: "https://example.com/", active: true, openedBy: "agent" },
        { label: "p2", page: {}, targetId: "t2", title: "Mail", url: "https://mail.example/", active: false, openedBy: "unknown" },
      ]),
      handOff: async () => (record("handOff"), states.set(name, "user_control")),
      finish: async ({ keep }) => record("finish " + JSON.stringify(keep)),
    };
  };
  Object.assign(globalThis, {
    listTaskSpaces: async () => (record("listTaskSpaces"), spaces),
    createTaskSpace: async (name) => {
      record("createTaskSpace " + name);
      if (find(name)) throw Object.assign(new Error("name in use"), { error_code: "EGO_TASK_SPACE_NAME_IN_USE" });
      return taskSpace(name);
    },
    useTaskSpace: async (name) => {
      record("useTaskSpace " + name);
      if (!find(name)) throw Object.assign(new Error("not found"), { error_code: "EGO_TASK_SPACE_NOT_FOUND" });
      if (find(name).ownership !== "agent") throw new Error("not the agent's space");
      return taskSpace(name);
    },
    takeOverTaskSpace: async (name) => (record("takeOverTaskSpace " + name), taskSpace(name)),
    claimTaskSpace: async (name) => (record("claimTaskSpace " + name), taskSpace(name)),
  });
}
`;

/** Executes each `ego-browser nodejs` script as an ES module against the synthetic SDK. */
const withSdk =
  (ownership: Ownership | undefined, outputs: Array<string> = []): Respond =>
  (input, node) =>
    input.command === "pgrep"
      ? Effect.succeed(output({}))
      : node
          .run({
            command: process.execPath,
            args: ["--input-type=module"],
            stdin: syntheticSdk(ownership) + (input.stdin ?? ""),
          })
          .pipe(
            Effect.tap((result) => Effect.sync(() => outputs.push(result.stdout + result.stderr))),
            Effect.orDie,
          );

const sdkCalls = (text: string): ReadonlyArray<string> =>
  text
    .split("\n")
    .filter((line) => line.startsWith("sdk "))
    .map((line) => line.slice(4));

const shotsFolder = (stdin: string | undefined) =>
  JSON.parse(/^globalThis\.SHOTS = ("(?:[^"\\]|\\.)*");/.exec(stdin ?? "")?.[1] ?? '""') as string;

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
          assert.equal(Duration.toMillis(Duration.fromInputUnsafe(call?.timeout ?? 0)), 5_000);
          assert.equal(call?.maxOutputBytes, MCP_TOOL_RESULT_MAX_BYTES);
          assert.equal(call?.outputMode, "truncate");
          const stdin = call?.stdin ?? "";
          // One prelude line, so the agent's line numbers stay its own.
          assert.isTrue(stdin.endsWith(` ${SCRIPT}`));
          assert.notInclude(stdin.slice(0, -SCRIPT.length), "\n");
          assert.deepStrictEqual([...new Set(stdin.match(/z3code-[0-9a-f]{16}\b/g))], [SPACE]);
        }),
    ),
  );

  it.effect.each([
    {
      name: "creates the space on first use",
      ownership: undefined,
      script: SCRIPT,
      tag: "Completed",
      sdk: ["listTaskSpaces", `createTaskSpace ${SPACE}`, 'goto p1 "https://example.com"'],
    },
    {
      name: "opens the space the agent controls",
      ownership: "agent",
      script: SCRIPT,
      tag: "Completed",
      sdk: ["listTaskSpaces", `useTaskSpace ${SPACE}`, 'goto p1 "https://example.com"'],
      status: `"${SPACE}" ready`,
    },
    {
      name: "waits on the user once the script hands the space over",
      ownership: "agent",
      script: "await task.handOff();",
      tag: "UserInControl",
      sdk: ["listTaskSpaces", `useTaskSpace ${SPACE}`, "handOff"],
      status: `"${SPACE}" user_control`,
    },
    {
      name: "waits while the user holds a handed-off space",
      ownership: "agentDelegatedToUser",
      script: SCRIPT,
      tag: "UserInControl",
      sdk: ["listTaskSpaces"],
      reclaim: `takeOverTaskSpace("${SPACE}")`,
    },
    {
      name: "waits while the user holds a finished space with their pages",
      ownership: "user",
      script: SCRIPT,
      tag: "UserInControl",
      sdk: ["listTaskSpaces"],
      reclaim: `claimTaskSpace("${SPACE}")`,
    },
    {
      name: "lets the agent's script take a handed-off space back",
      ownership: "agentDelegatedToUser",
      script: `task = await takeOverTaskSpace("${SPACE}"); ${SCRIPT}`,
      tag: "Completed",
      sdk: ["listTaskSpaces", `takeOverTaskSpace ${SPACE}`, 'goto p1 "https://example.com"'],
    },
    {
      name: "lets the agent's script declare its own task",
      ownership: "user",
      script: `const task = await claimTaskSpace("${SPACE}"); ${SCRIPT}`,
      tag: "Completed",
      sdk: ["listTaskSpaces", `claimTaskSpace ${SPACE}`, 'goto p1 "https://example.com"'],
    },
  ] as const)("$name", ({ ownership, script, tag, sdk, ...expected }) =>
    withEgoLite(withSdk(ownership), () =>
      Effect.gen(function* () {
        const browser = yield* BrowserBackend;
        const reported = yield* browser.runScript({ threadId, script, timeoutMs: 20_000 });
        const text = "output" in reported ? reported.output : "";
        assert.equal(reported._tag, tag, text);
        assert.deepStrictEqual(sdkCalls(text), sdk);
        assert.notInclude(text, "Private tab");
        if ("reclaim" in expected) assert.include(text, expected.reclaim);
        if ("status" in expected) assert.include(text, expected.status);
      }),
    ),
  );

  it.effect.each([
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
    {
      name: "only another space waits on the user",
      result: output({ stderr: '[9 "trip" user_control: p1 "Sign in"]\n' }),
      tag: "Completed",
    },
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

  it.effect("reads the guide once and finds sections by any heading", () =>
    withEgoLite(
      () =>
        Effect.succeed({
          ...output({}),
          stdout: [
            "[ego-browser:skill] ego-browser usage guide v2.3.1 (macos)",
            "",
            "# ego-browser usage guide",
            "",
            "## Core concepts",
            "",
            "- Round: one script.",
            "",
            "## Managing Pages and control",
            "",
            "### Finishing when done",
            "",
            "Call finish.",
            "",
            "[ego-browser:skill] end of guide v2.3.1",
          ].join("\n"),
        }),
      (calls) =>
        Effect.gen(function* () {
          const browser = yield* BrowserBackend;
          const contents =
            "Sections:\n- Core concepts\n- Managing Pages and control / Finishing when done";
          const opening = yield* browser.guide(undefined);
          assert.include(opening, `${contents}\n\n## Core concepts\n\n- Round: one script.`);
          const finishing = yield* browser.guide("finishing");
          assert.include(finishing, "### Finishing when done\n\nCall finish.");
          assert.notInclude(finishing, "Core concepts");
          assert.include(yield* browser.guide("popups"), contents);
          for (const text of [opening, finishing]) {
            assert.isTrue(text.startsWith("In the browser tool, `task` is already"));
          }
          assert.lengthOf(calls, 1);
        }),
    ),
  );

  const threadFolder = Effect.gen(function* () {
    const { browserDir } = yield* ServerConfig.ServerConfig;
    return (yield* Path.Path).join(browserDir, SPACE);
  });
  const markUsed = Effect.gen(function* () {
    yield* (yield* FileSystem.FileSystem)
      .makeDirectory(yield* threadFolder, { recursive: true })
      .pipe(Effect.orDie);
  });

  describe("reading a thread's task space", () => {
    it.effect("asks nothing for a thread that never used the browser", () =>
      withEgoLite(
        () => Effect.succeed(output({})),
        (calls) =>
          Effect.gen(function* () {
            const space = yield* (yield* BrowserBackend).readTaskSpace(threadId);
            assert.deepStrictEqual(space, { _tag: "None" });
            assert.lengthOf(calls, 0);
          }),
      ),
    );

    it.effect("does not start ego lite to read the pages", () =>
      withEgoLite(
        (input) => Effect.succeed(output({ code: input.command === "pgrep" ? 1 : 0 })),
        (calls) =>
          Effect.gen(function* () {
            yield* markUsed;
            const space = yield* (yield* BrowserBackend).readTaskSpace(threadId);
            assert.deepStrictEqual(space, { _tag: "NotRunning" });
            assert.deepStrictEqual(
              calls.map((call) => call.command),
              ["pgrep"],
            );
          }),
      ),
    );

    it.effect.each([
      {
        ownership: "agent",
        expected: {
          _tag: "WithAgent",
          pages: [
            { title: "Example", url: "https://example.com/" },
            { title: "Mail", url: "https://mail.example/" },
          ],
        },
        sdk: ["listTaskSpaces", `useTaskSpace ${SPACE}`, "tabs"],
      },
      {
        ownership: "agentDelegatedToUser",
        expected: { _tag: "WithUser" },
        sdk: ["listTaskSpaces"],
      },
      { ownership: "user", expected: { _tag: "Finished" }, sdk: ["listTaskSpaces"] },
      { ownership: undefined, expected: { _tag: "None" }, sdk: ["listTaskSpaces"] },
    ] as const)(
      "reads a space ($ownership) without creating it or taking it from the user",
      ({ ownership, expected, sdk }) => {
        const outputs: Array<string> = [];
        return withEgoLite(withSdk(ownership, outputs), () =>
          Effect.gen(function* () {
            yield* markUsed;
            const space = yield* (yield* BrowserBackend).readTaskSpace(threadId);
            assert.deepStrictEqual(space, expected);
            assert.deepStrictEqual(sdkCalls(outputs.at(-1) ?? ""), sdk);
            assert.notInclude(outputs.at(-1), "Private tab");
          }),
        );
      },
    );

    it.effect("fails when ego lite cannot be reached", () =>
      withEgoLite(
        (input) =>
          Effect.succeed(
            output(input.command === "pgrep" ? {} : { code: 5, stderr: "Failed to connect" }),
          ),
        () =>
          Effect.gen(function* () {
            yield* markUsed;
            const exit = yield* (yield* BrowserBackend).readTaskSpace(threadId).pipe(Effect.exit);
            assert.isTrue(Exit.isFailure(exit));
            assert.include(String(exit), "pages");
          }),
      ),
    );
  });

  describe("opening a link the user chose", () => {
    const LINK = "https://example.com/docs";

    it.effect.each([
      {
        ownership: undefined,
        result: "Opened",
        sdk: ["listTaskSpaces", `createTaskSpace ${SPACE}`, `goto p1 ${JSON.stringify(LINK)}`],
      },
      {
        ownership: "agent",
        result: "Opened",
        sdk: [
          "listTaskSpaces",
          `useTaskSpace ${SPACE}`,
          "newPage",
          `goto p2 ${JSON.stringify(LINK)}`,
        ],
      },
      { ownership: "agentDelegatedToUser", result: "WithUser", sdk: ["listTaskSpaces"] },
      { ownership: "user", result: "WithUser", sdk: ["listTaskSpaces"] },
    ] as const)(
      "opens it in the thread's space ($ownership) only when the agent may use it",
      ({ ownership, result, sdk }) => {
        const outputs: Array<string> = [];
        return withEgoLite(withSdk(ownership, outputs), () =>
          Effect.gen(function* () {
            const opened = yield* (yield* BrowserBackend).openUrl({ threadId, url: LINK });
            assert.equal(opened, result);
            assert.deepStrictEqual(sdkCalls(outputs.at(-1) ?? ""), sdk);
            // Archiving the thread now ends the space the link opened.
            assert.isTrue(yield* (yield* FileSystem.FileSystem).exists(yield* threadFolder));
          }),
        );
      },
    );

    it.effect.each([
      `https://example.com/?q='";</script>\`\${process.exit(9)}\\`,
      "https://example.com/  ",
      "https://example.com/a\nawait createTaskSpace('other')",
    ])("passes %j to the page as data", (url) => {
      const outputs: Array<string> = [];
      return withEgoLite(withSdk(undefined, outputs), () =>
        Effect.gen(function* () {
          assert.equal(yield* (yield* BrowserBackend).openUrl({ threadId, url }), "Opened");
          assert.deepStrictEqual(sdkCalls(outputs.at(-1) ?? ""), [
            "listTaskSpaces",
            `createTaskSpace ${SPACE}`,
            `goto p1 ${JSON.stringify(url)}`,
          ]);
        }),
      );
    });
  });

  describe("ending a thread's task space", () => {
    const usedBefore = Effect.gen(function* () {
      const browser = yield* BrowserBackend;
      yield* browser.runScript({ threadId, script: SCRIPT, timeoutMs: 20_000 });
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

    it.effect.each([
      {
        ownership: "agent",
        sdk: ["listTaskSpaces", `useTaskSpace ${SPACE}`, "finish []"],
      },
      { ownership: "agentDelegatedToUser", sdk: ["listTaskSpaces"] },
      { ownership: "user", sdk: ["listTaskSpaces"] },
      { ownership: undefined, sdk: ["listTaskSpaces"] },
    ] as const)(
      "finishes only a space the agent controls ($ownership) and deletes the screenshots",
      ({ ownership, sdk }) => {
        const outputs: Array<string> = [];
        return withEgoLite(withSdk(ownership, outputs), (calls) =>
          Effect.gen(function* () {
            const folder = yield* usedBefore;
            yield* (yield* BrowserBackend).endTaskSpace(threadId);
            assert.deepStrictEqual(calls[1]?.args, ["-x", "ego lite"]);
            assert.deepStrictEqual(sdkCalls(outputs.at(-1) ?? ""), sdk);
            assert.isFalse(yield* (yield* FileSystem.FileSystem).exists(folder));
          }),
        );
      },
    );

    it.effect("keeps a handoff visible without keeping its screenshots across hibernation", () => {
      const outputs: Array<string> = [];
      return withEgoLite(withSdk("agentDelegatedToUser", outputs), () =>
        Effect.gen(function* () {
          const folder = yield* usedBefore;
          const browser = yield* BrowserBackend;
          yield* browser.endTaskSpace(threadId, "hibernate");
          assert.deepStrictEqual(yield* browser.readTaskSpace(threadId), { _tag: "WithUser" });
          assert.deepStrictEqual(sdkCalls(outputs.at(-1) ?? ""), ["listTaskSpaces"]);
          assert.deepStrictEqual(yield* (yield* FileSystem.FileSystem).readDirectory(folder), []);
        }),
      );
    });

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
