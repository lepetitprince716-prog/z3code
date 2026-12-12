// @effect-diagnostics nodeBuiltinImport:off
import * as NodeCrypto from "node:crypto";

import {
  type BrowserAvailability,
  BrowserBackendError,
  BrowserTaskSpace,
  type ThreadId,
} from "@t3tools/contracts";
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
import * as Schema from "effect/Schema";

import * as ServerConfig from "../config.ts";
import * as ProcessRunner from "../processRunner.ts";
import { BrowserBackend, type BrowserScriptResult } from "./BrowserBackend.ts";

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
  return `const space = ${findSpace(name)}; if (space?.ownership === "agent") await (await useTaskSpace(${name})).finish({ keep: [] }); else if (space) console.log(${JSON.stringify(REPLY + "WithUser")});`;
};

// ego lite ends every script's output with a status line, so a reply is the line with this mark.
const REPLY = "z3code-reply ";
const readReply = (output: string) =>
  output
    .split("\n")
    .find((line) => line.startsWith(REPLY))
    ?.slice(REPLY.length);

// Pages are read only from a space the agent controls; the SDK's blank anchor tab has no label.
const pagesScript = (spaceName: string) => {
  const name = JSON.stringify(spaceName);
  return `const space = ${findSpace(name)}; const pages = space?.ownership === "agent" ? (await (await useTaskSpace(${name})).tabs()).filter((tab) => tab.label).map(({ title, url }) => ({ title, url })) : []; console.log(${JSON.stringify(REPLY)} + JSON.stringify(space === undefined ? { _tag: "None" } : space.ownership === "agent" ? { _tag: "WithAgent", pages } : space.ownership === "user" ? { _tag: "Finished" } : { _tag: "WithUser" }));`;
};

// The URL is a string literal, never code. A new space opens on its own `p1`; in an existing one
// the link gets a new page, so the agent's pages stay as they were.
const openScript = (spaceName: string, url: string) => {
  const name = JSON.stringify(spaceName);
  return `const space = ${findSpace(name)}; if (space !== undefined && space.ownership !== "agent") { console.log(${JSON.stringify(`${REPLY}WithUser`)}); } else { const page = space === undefined ? (await createTaskSpace(${name})).page("p1") : await (await useTaskSpace(${name})).newPage(); await page.goto(${JSON.stringify(url)}); console.log(${JSON.stringify(`${REPLY}Opened`)}); }`;
};

const decodeTaskSpace = Schema.decodeUnknownEffect(Schema.fromJsonString(BrowserTaskSpace));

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
        const screenshots = yield* readScreenshots(shots);
        // The status line ego lite prints last names the space `user_control` after `handOff()`.
        return output.includes(`"${spaceName}" user_control`)
          ? { _tag: "UserInControl", spaceName, output, screenshots }
          : { _tag: "Completed", output, screenshots };
      }
      if (output.includes(USER_IN_CONTROL_TEXT)) {
        return { _tag: "UserInControl", spaceName, output, screenshots: [] };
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

  // Looks for the app without starting it, which any `ego-browser nodejs` call would.
  const isRunning = () =>
    processRunner
      .run({ command: "pgrep", args: ["-x", "ego lite"] })
      .pipe(Effect.map((result) => result.code === 0));

  const readTaskSpace = Effect.fn("EgoLite.readTaskSpace")(function* (threadId: ThreadId) {
    const failed = (cause: unknown) =>
      new BrowserBackendError({ operation: "pages", threadId, cause });
    if (!(yield* fileSystem.exists(threadDirectory(threadId)).pipe(Effect.mapError(failed)))) {
      return { _tag: "None" } as const;
    }
    if (!(yield* isRunning().pipe(Effect.mapError(failed)))) return { _tag: "NotRunning" } as const;
    const result = yield* processRunner
      .run({ command: CLI, args: ["nodejs"], stdin: pagesScript(taskSpaceName(threadId)) })
      .pipe(Effect.mapError(failed));
    const reply = readReply(result.stdout + result.stderr);
    if (result.code !== 0 || reply === undefined) return yield* failed(result);
    return yield* decodeTaskSpace(reply).pipe(Effect.mapError(failed));
  });

  const openUrl = Effect.fn("EgoLite.openUrl")(function* (input: {
    readonly threadId: ThreadId;
    readonly url: string;
  }) {
    const failed = (cause: unknown) =>
      new BrowserBackendError({ operation: "open", threadId: input.threadId, cause });
    // The folder marks the thread as having a space, so archiving it ends the space.
    yield* fileSystem
      .makeDirectory(threadDirectory(input.threadId), { recursive: true })
      .pipe(Effect.mapError(failed));
    const result = yield* processRunner
      .run({
        command: CLI,
        args: ["nodejs"],
        stdin: openScript(taskSpaceName(input.threadId), input.url),
      })
      .pipe(Effect.mapError(failed));
    const reply = readReply(result.stdout + result.stderr);
    if (result.code !== 0 || (reply !== "Opened" && reply !== "WithUser")) {
      return yield* failed(result);
    }
    return reply;
  });

  const endTaskSpace = Effect.fn("EgoLite.endTaskSpace")(function* (
    threadId: ThreadId,
    reason: "hibernate" | "archive" = "archive",
  ) {
    const failed = (cause: unknown) =>
      new BrowserBackendError({ operation: "cleanup", threadId, cause });
    const directory = threadDirectory(threadId);
    if (!(yield* fileSystem.exists(directory).pipe(Effect.mapError(failed)))) return;
    let withUser = false;
    // A thread's cleanup must not open the browser.
    if (yield* isRunning().pipe(Effect.mapError(failed))) {
      const finished = yield* processRunner
        .run({ command: CLI, args: ["nodejs"], stdin: finishScript(taskSpaceName(threadId)) })
        .pipe(Effect.mapError(failed));
      if (finished.code !== 0) return yield* failed(finished);
      withUser = readReply(finished.stdout + finished.stderr) === "WithUser";
    }
    yield* fileSystem.remove(directory, { recursive: true }).pipe(Effect.mapError(failed));
    // Only the empty directory tells readTaskSpace to look up a handoff after hibernation.
    if (withUser && reason === "hibernate") {
      yield* fileSystem.makeDirectory(directory, { recursive: true }).pipe(Effect.mapError(failed));
    }
  });

  return BrowserBackend.of({
    availability: Ref.get(availability),
    refreshAvailability: readAvailability.pipe(Effect.tap((value) => Ref.set(availability, value))),
    runScript,
    guide,
    readTaskSpace,
    openUrl,
    endTaskSpace,
  });
});

export const layer = Layer.effect(BrowserBackend, make);
