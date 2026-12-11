// @effect-diagnostics nodeBuiltinImport:off
import * as NodeCrypto from "node:crypto";

import type { BrowserAvailability, ThreadId } from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { resolveCommandPath } from "@t3tools/shared/shell";
import { MCP_TOOL_RESULT_MAX_BYTES } from "@t3tools/shared/toolOutput";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import type { PlatformError } from "effect/PlatformError";
import * as Ref from "effect/Ref";

import * as ServerConfig from "../config.ts";
import * as ProcessRunner from "../processRunner.ts";
import { BrowserBackend, BrowserBackendError, type BrowserScriptResult } from "./BrowserBackend.ts";

const CLI = "ego-browser";
const APP_INFO_PLIST = "/Applications/ego lite.app/Contents/Info.plist";
const UNREACHABLE_EXIT_CODE = 5;
// Printed without `--session`, an uncaught SDK error has no `error_code`; ego lite's own host
// recognizes a takeover by this text, and the prelude's stand-in `task` throws it too.
const USER_IN_CONTROL_TEXT = "Control of this task space is with the user";
const UNAVAILABLE: BrowserAvailability = { available: false };

/** The thread's task space: a valid ego lite name that agents' own names do not take. */
const taskSpaceName = (threadId: ThreadId) =>
  `z3code-${NodeCrypto.createHash("sha256").update(threadId).digest("hex").slice(0, 16)}`;

const findSpace = (name: string) =>
  `(await listTaskSpaces()).find((entry) => entry.name === ${name})`;

// One line, so the agent's line numbers stay its own, and no top-level names, so the agent may
// declare `task` itself. A space the user holds is never taken back here: `task` throws on use,
// and the agent's own script reclaims the space once the user agrees. `await` asks for `then`.
const scriptPrelude = (spaceName: string, shotsDir: string) => {
  const name = JSON.stringify(spaceName);
  return `globalThis.SHOTS = ${JSON.stringify(shotsDir)}; globalThis.task = await (async () => { const space = ${findSpace(name)}; if (space === undefined) return createTaskSpace(${name}); if (space.ownership === "agent") return useTaskSpace(${name}); const held = new Error(\`${USER_IN_CONTROL_TEXT}. Once they say you may continue, take it back with: task = await \${space.ownership === "user" ? "claimTaskSpace" : "takeOverTaskSpace"}(${name});\`); return new Proxy({}, { get: (_, key) => { if (key !== "then") throw held; } }); })(); `;
};

// Only a space the agent controls is finished; one the user holds is theirs to keep.
const finishScript = (spaceName: string) => {
  const name = JSON.stringify(spaceName);
  return `const space = ${findSpace(name)}; if (space?.ownership === "agent") await (await useTaskSpace(${name})).finish({ keep: [] });`;
};

const THREAD_USAGE =
  "In the browser tool, `task` is already this thread's task space and `SHOTS` an absolute folder whose PNG files come back as images. Where the guide below creates or opens a space by name, use `task` instead, and work in no other space.";

interface GuideSection {
  readonly headings: ReadonlyArray<string>;
  readonly text: string;
}

const guideSections = (guide: string): ReadonlyArray<GuideSection> =>
  guide
    .split(/^(?=## )/m)
    .slice(1)
    .map((text) => ({
      headings: [...text.matchAll(/^#{2,3} (.+)$/gm)].map(([, heading]) => heading ?? ""),
      text: text.trimEnd(),
    }));

const guideContents = (sections: ReadonlyArray<GuideSection>) =>
  `Sections:\n${sections.map((section) => `- ${section.headings.join(" / ")}`).join("\n")}`;

const make = Effect.gen(function* () {
  const processRunner = yield* ProcessRunner.ProcessRunner;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const config = yield* ServerConfig.ServerConfig;

  // A plain `ego-browser` call starts the browser, so this only looks for the CLI and the app.
  const readAvailability = Effect.gen(function* () {
    if ((yield* resolveCommandPath(CLI)) === null) return UNAVAILABLE;
    if ((yield* HostProcess.Platform) !== "darwin") return { available: true };
    const plist = yield* processRunner.run({
      command: "plutil",
      args: ["-extract", "CFBundleShortVersionString", "raw", APP_INFO_PLIST],
    });
    return plist.code === 0 ? { available: true, version: plist.stdout.trim() } : UNAVAILABLE;
  }).pipe(
    Effect.provideService(FileSystem.FileSystem, fileSystem),
    Effect.provideService(Path.Path, path),
    Effect.catch((error) =>
      Effect.logWarning("could not read the ego lite app version", { reason: error._tag }).pipe(
        Effect.as(UNAVAILABLE),
      ),
    ),
    Effect.withSpan("EgoLite.readAvailability"),
  );
  const availability = yield* Ref.make(yield* readAvailability);

  const threadDirectory = (threadId: ThreadId) =>
    path.join(config.browserDir, taskSpaceName(threadId));

  const readScreenshots = Effect.fn("EgoLite.readScreenshots")(function* (directory: string) {
    const names = (yield* fileSystem.readDirectory(directory))
      .filter((name) => name.toLowerCase().endsWith(".png"))
      .toSorted();
    return yield* Effect.forEach(names, (name) => fileSystem.readFile(path.join(directory, name)));
  });

  const runScript = Effect.fn("EgoLite.runScript")(
    function* (input: {
      readonly threadId: ThreadId;
      readonly script: string;
      readonly timeoutMs: number;
    }): Effect.fn.Return<BrowserScriptResult, PlatformError | ProcessRunner.ProcessRunError> {
      const spaceName = taskSpaceName(input.threadId);
      const directory = threadDirectory(input.threadId);
      yield* fileSystem.makeDirectory(directory, { recursive: true });
      const shots = yield* fileSystem.makeTempDirectory({ directory, prefix: "call-" });
      // Not `--session`: its runtime holds back a script's console output until a later call.
      const result = yield* processRunner.run({
        command: CLI,
        args: ["nodejs"],
        stdin: scriptPrelude(spaceName, shots) + input.script,
        timeout: Duration.millis(input.timeoutMs),
        timeoutBehavior: "timedOutResult",
        maxOutputBytes: MCP_TOOL_RESULT_MAX_BYTES,
        outputMode: "truncate",
        truncatedMarker: "\n[output truncated]",
      });
      if (result.timedOut) {
        return { _tag: "TimedOut", timeoutMs: input.timeoutMs };
      }
      const output = result.stdout + result.stderr;
      if (result.code === 0) {
        return {
          _tag: "Completed",
          output,
          screenshots: yield* readScreenshots(shots),
        };
      }
      if (output.includes(USER_IN_CONTROL_TEXT)) {
        return { _tag: "UserInControl", spaceName, output };
      }
      return result.code === UNREACHABLE_EXIT_CODE
        ? { _tag: "Unreachable", output }
        : { _tag: "Failed", output };
    },
    (effect, input) =>
      effect.pipe(
        Effect.mapError(
          (cause) =>
            new BrowserBackendError({ operation: "script", threadId: input.threadId, cause }),
        ),
      ),
  );

  // The guide is built into the CLI, so one read serves the server's lifetime.
  let guideText: string | undefined;
  const readGuide = Effect.suspend(() =>
    guideText !== undefined
      ? Effect.succeed(guideText)
      : processRunner.run({ command: CLI, args: ["skill"] }).pipe(
          Effect.mapError((cause) => new BrowserBackendError({ operation: "guide", cause })),
          Effect.flatMap((result) =>
            result.code === 0
              ? Effect.succeed(result.stdout)
              : Effect.fail(new BrowserBackendError({ operation: "guide", cause: result })),
          ),
          Effect.tap((text) =>
            Effect.sync(() => {
              guideText = text;
            }),
          ),
        ),
  );

  const guide = Effect.fn("EgoLite.guide")(function* (topic: string | undefined) {
    const sections = guideSections(yield* readGuide);
    if (topic === undefined) {
      return [THREAD_USAGE, guideContents(sections), sections[0]?.text ?? ""].join("\n\n");
    }
    const needle = topic.toLowerCase();
    const matches = sections.filter((section) =>
      section.headings.some((heading) => heading.toLowerCase().includes(needle)),
    );
    const body =
      matches.length === 0 ? [guideContents(sections)] : matches.map((section) => section.text);
    return [THREAD_USAGE, ...body].join("\n\n");
  });

  const endTaskSpace = Effect.fn("EgoLite.endTaskSpace")(function* (threadId: ThreadId) {
    const failed = (cause: unknown) =>
      new BrowserBackendError({ operation: "cleanup", threadId, cause });
    const directory = threadDirectory(threadId);
    if (!(yield* fileSystem.exists(directory).pipe(Effect.mapError(failed)))) return;
    // Looks for the app without starting it: a thread's cleanup must not open the browser.
    const running = yield* processRunner
      .run({ command: "pgrep", args: ["-x", "ego lite"] })
      .pipe(Effect.mapError(failed));
    if (running.code === 0) {
      const finished = yield* processRunner
        .run({ command: CLI, args: ["nodejs"], stdin: finishScript(taskSpaceName(threadId)) })
        .pipe(Effect.mapError(failed));
      if (finished.code !== 0) return yield* failed(finished);
    }
    yield* fileSystem.remove(directory, { recursive: true }).pipe(Effect.mapError(failed));
  });

  return BrowserBackend.of({
    availability: Ref.get(availability),
    refreshAvailability: readAvailability.pipe(Effect.tap((value) => Ref.set(availability, value))),
    runScript,
    guide,
    endTaskSpace,
  });
});

export const layer = Layer.effect(BrowserBackend, make);
