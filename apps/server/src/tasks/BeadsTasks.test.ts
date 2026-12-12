import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { BeadsTaskId, ThreadId, type BeadsTask } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as TestClock from "effect/testing/TestClock";

import * as ProcessRunner from "../processRunner.ts";
import * as BeadsTasks from "./BeadsTasks.ts";

const DIR = "/work/tasks";
const NOW = Date.parse("2026-12-11T12:00:00Z");
const daysAgo = (days: number) => DateTime.formatIso(DateTime.makeUnsafe(NOW - days * 86_400_000));
const prefix = (actor: string) => ["bd", "--actor", actor, "-C", DIR, "--json", "--sandbox"];

interface Reply {
  readonly code: number;
  readonly stdout?: string;
}

const fakeBd = (reply: (subcommand: string | undefined) => Reply) => {
  const calls: Array<ReadonlyArray<string>> = [];
  const run: ProcessRunner.ProcessRunner["Service"]["run"] = (input) =>
    Effect.sync(() => {
      calls.push([input.command, ...input.args]);
      const { code, stdout = "" } = reply(input.args[6]);
      return {
        stdout,
        stderr: "",
        code: ChildProcessSpawner.ExitCode(code),
        timedOut: false,
        stdoutTruncated: false,
        stderrTruncated: false,
        stdoutInvalidUtf8: false,
        stderrInvalidUtf8: false,
      };
    });
  const layer = BeadsTasks.layer.pipe(
    Layer.provide(
      Layer.mergeAll(Layer.succeed(ProcessRunner.ProcessRunner, { run }), NodeServices.layer),
    ),
  );
  return { calls, layer };
};

const issue = (id: string, fields: Record<string, unknown> = {}) => ({
  id,
  title: `Task ${id}`,
  status: "blocked",
  priority: 2,
  issue_type: "task",
  created_at: daysAgo(30),
  updated_at: daysAgo(1),
  ...fields,
});

const task: BeadsTask = {
  id: BeadsTaskId.make("demo-a1"),
  title: "--force: rewrite the parser",
  description: "Keep `--dry-run` behaviour.",
  status: "open",
  labels: [],
  updatedAt: daysAgo(1),
};
const threadId = ThreadId.make("thread-9f8e7d6c-abc123");
const actor = "codex-gpt-6.3/z3code#abc123";
const assignInput = {
  directory: DIR,
  task,
  provider: "codex",
  model: "gpt-6.3",
  threadId,
  actorTemplate: "",
};
const assignment = {
  taskId: task.id,
  directory: DIR,
  actor,
  threadId,
  provider: "codex",
  model: "gpt-6.3",
  claimedAt: daysAgo(0),
  referenceWritten: true,
};

const claimArgs = [
  ...prefix(actor),
  "update",
  "demo-a1",
  "--if-status",
  "open",
  "--if-assignee",
  "",
  "--status",
  "in_progress",
  "--assignee",
  actor,
];
const releaseArgs = (note: string, from = "in_progress") => [
  ...prefix(actor),
  "update",
  "demo-a1",
  "--if-status",
  from,
  "--if-assignee",
  actor,
  `--append-notes=${note}`,
  "--status",
  "open",
  "--assignee",
  "",
];

describe("BeadsTasks", () => {
  it.effect("caches the board per directory until it expires, is refreshed or is written", () => {
    const bd = fakeBd((subcommand) =>
      subcommand === "list"
        ? {
            code: 0,
            stdout: JSON.stringify([
              issue("demo-new", { labels: ["wait:review"], notes: "Pick a base model" }),
              issue("demo-old", { updated_at: daysAgo(8), assignee: "someone", labels: null }),
            ]),
          }
        : subcommand === "ready"
          ? { code: 0, stdout: "null" }
          : { code: 0 },
    );
    return Effect.gen(function* () {
      yield* TestClock.setTime(NOW);
      const tasks = yield* BeadsTasks.BeadsTasks;
      const read = { directory: DIR, waitingLabelPattern: "wait:*" };
      const board = yield* tasks.board(read);
      assert.deepStrictEqual(bd.calls, [
        [
          ...prefix("z3code"),
          "list",
          "--status",
          "blocked",
          "--limit",
          "0",
          "--label-pattern",
          "wait:*",
        ],
        [...prefix("z3code"), "ready"],
      ]);
      assert.deepStrictEqual(
        board.waiting.map((entry) => [entry.id, entry.labels, entry.notes]),
        [["demo-new", ["wait:review"], "Pick a base model"]],
      );
      assert.deepStrictEqual(
        board.staleWaiting.map((entry) => [entry.id, entry.labels, entry.assignee]),
        [["demo-old", [], "someone"]],
      );
      assert.deepStrictEqual(board.ready, []);

      yield* tasks.board(read);
      assert.strictEqual(bd.calls.length, 2);
      yield* TestClock.adjust("31 seconds");
      yield* tasks.board(read);
      assert.strictEqual(bd.calls.length, 4);
      yield* tasks.board({ ...read, refresh: true });
      assert.strictEqual(bd.calls.length, 6);
      yield* tasks.close(assignment);
      yield* tasks.board(read);
      assert.strictEqual(bd.calls.length, 9);
      // A changed filter in settings is read at once, not after the cached board expires.
      yield* tasks.board({ directory: DIR });
      assert.deepStrictEqual(bd.calls.slice(9), [
        [...prefix("z3code"), "list", "--status", "blocked", "--limit", "0"],
        [...prefix("z3code"), "ready"],
      ]);
    }).pipe(Effect.provide(bd.layer));
  });

  it.effect("claims before launching and writes the thread reference back", () => {
    const bd = fakeBd(() => ({ code: 0 }));
    return Effect.gen(function* () {
      yield* TestClock.setTime(NOW);
      const tasks = yield* BeadsTasks.BeadsTasks;
      const launched: Array<{ readonly calls: number; readonly firstMessage: string }> = [];
      const result = yield* tasks.assign(assignInput, (claim) =>
        Effect.sync(() => {
          launched.push({ calls: bd.calls.length, firstMessage: claim.firstMessage });
        }),
      );
      assert.deepStrictEqual(launched, [
        {
          calls: 1,
          firstMessage: "demo-a1: --force: rewrite the parser\n\nKeep `--dry-run` behaviour.",
        },
      ]);
      assert.deepStrictEqual(bd.calls, [
        claimArgs,
        [
          ...prefix(actor),
          "update",
          "demo-a1",
          "--if-assignee",
          actor,
          `--append-notes=z3code thread ${threadId} (codex gpt-6.3)`,
          "--assignee",
          actor,
        ],
      ]);
      assert.deepStrictEqual(result, assignment);
    }).pipe(Effect.provide(bd.layer));
  });

  it.effect("starts no thread when another actor won the claim", () => {
    const bd = fakeBd(() => ({ code: 13 }));
    return Effect.gen(function* () {
      const tasks = yield* BeadsTasks.BeadsTasks;
      let launches = 0;
      const error = yield* tasks
        .assign(assignInput, () => Effect.sync(() => void launches++))
        .pipe(Effect.flip);
      assert.strictEqual(error._tag, "BeadsTaskClaimRejectedError");
      assert.strictEqual(launches, 0);
      assert.deepStrictEqual(bd.calls, [claimArgs]);
    }).pipe(Effect.provide(bd.layer));
  });

  it.effect("refuses an actor template that renders empty before running bd", () => {
    const bd = fakeBd(() => ({ code: 0 }));
    return Effect.gen(function* () {
      const tasks = yield* BeadsTasks.BeadsTasks;
      const error = yield* tasks
        .assign(
          { ...assignInput, actorTemplate: "{thread}", threadId: ThreadId.make("--") },
          () => Effect.void,
        )
        .pipe(Effect.flip);
      assert.strictEqual(error._tag, "BeadsTaskActorEmptyError");
      assert.deepStrictEqual(bd.calls, []);
    }).pipe(Effect.provide(bd.layer));
  });

  it.effect("reads one task in either shape bd prints it", () => {
    let stdout = "";
    const bd = fakeBd(() => ({ code: 0, stdout }));
    return Effect.gen(function* () {
      const tasks = yield* BeadsTasks.BeadsTasks;
      const read = { directory: DIR, taskId: task.id };
      stdout = JSON.stringify([issue("demo-a1", { status: "in_progress", assignee: actor })]);
      const listed = yield* tasks.show(read);
      stdout = JSON.stringify(issue("demo-a1", { status: "closed", labels: null }));
      const single = yield* tasks.show(read);
      stdout = "[]";
      const missing = yield* tasks.show(read);
      assert.deepStrictEqual(
        [listed, single].map((shown) =>
          Option.map(shown, (entry) => [entry.status, entry.assignee]),
        ),
        [Option.some(["in_progress", actor]), Option.some(["closed", undefined])],
      );
      assert.isTrue(Option.isNone(missing));
      assert.deepStrictEqual(bd.calls[0], [...prefix("z3code"), "show", "demo-a1"]);
    }).pipe(Effect.provide(bd.layer));
  });

  it.effect("keeps the claim of a launched thread when the reference write fails", () => {
    let replies = [0, 1];
    const bd = fakeBd(() => {
      const [code = 0, ...rest] = replies;
      replies = rest;
      return { code };
    });
    return Effect.gen(function* () {
      yield* TestClock.setTime(NOW);
      const tasks = yield* BeadsTasks.BeadsTasks;
      const result = yield* tasks.assign(assignInput, () => Effect.void);
      assert.deepStrictEqual(result, { ...assignment, referenceWritten: false });
      assert.strictEqual(bd.calls.length, 2);
    }).pipe(Effect.provide(bd.layer));
  });

  it.effect("releases the claim when the launch fails", () => {
    const bd = fakeBd(() => ({ code: 0 }));
    return Effect.gen(function* () {
      const tasks = yield* BeadsTasks.BeadsTasks;
      const error = yield* tasks
        .assign(assignInput, () => Effect.fail("provider unavailable" as const))
        .pipe(Effect.flip);
      assert.strictEqual(error, "provider unavailable");
      assert.deepStrictEqual(bd.calls, [
        claimArgs,
        releaseArgs(`z3code could not start thread ${threadId}; claim released`),
      ]);
    }).pipe(Effect.provide(bd.layer));
  });

  it.effect("releases the claim when the launch is interrupted", () => {
    const bd = fakeBd(() => ({ code: 0 }));
    return Effect.gen(function* () {
      const tasks = yield* BeadsTasks.BeadsTasks;
      const started = yield* Deferred.make<void>();
      const fiber = yield* tasks
        .assign(assignInput, () =>
          Deferred.succeed(started, undefined).pipe(Effect.andThen(Effect.never)),
        )
        .pipe(Effect.forkChild);
      yield* Deferred.await(started);
      const exit = yield* Fiber.interrupt(fiber).pipe(Effect.andThen(Fiber.await(fiber)));
      assert.isTrue(Exit.hasInterrupts(exit));
      assert.deepStrictEqual(bd.calls, [
        claimArgs,
        releaseArgs(`z3code could not start thread ${threadId}; claim released`),
      ]);
    }).pipe(Effect.provide(bd.layer));
  });

  it.effect("guards lifecycle writes on the claim and leaves a task someone else handled", () => {
    let replies = [0, 13];
    const bd = fakeBd(() => {
      const [code = 0, ...rest] = replies;
      replies = rest;
      return { code };
    });
    return Effect.gen(function* () {
      const tasks = yield* BeadsTasks.BeadsTasks;
      const blocked = yield* tasks.blockOnQuestion(
        assignment,
        "  --which base model?\nSDXL or Flux, and why.",
      );
      const released = yield* tasks.release(assignment, "thread-failed", "in_progress");
      assert.deepStrictEqual([blocked, released], ["applied", "skipped"]);
      yield* tasks.resumeAfterAnswer(assignment);
      yield* tasks.close(assignment);
      yield* tasks.release(assignment, "thread-interrupted", "blocked");
      assert.deepStrictEqual(bd.calls, [
        [
          ...prefix(actor),
          "update",
          "demo-a1",
          "--if-status",
          "in_progress",
          "--if-assignee",
          actor,
          "--append-notes=--which base model?",
          "--status",
          "blocked",
        ],
        releaseArgs(`z3code thread ${threadId} failed; claim released`),
        [
          ...prefix(actor),
          "update",
          "demo-a1",
          "--if-status",
          "blocked",
          "--if-assignee",
          actor,
          "--status",
          "in_progress",
        ],
        [
          ...prefix(actor),
          "update",
          "demo-a1",
          "--if-status",
          "in_progress",
          "--if-assignee",
          actor,
          `--append-notes=Closed from z3code thread ${threadId}`,
          "--status",
          "closed",
        ],
        releaseArgs(`z3code thread ${threadId} was interrupted; claim released`, "blocked"),
      ]);
    }).pipe(Effect.provide(bd.layer));
  });

  it.effect("defers only the named stale waiting tasks that nobody holds", () => {
    const bd = fakeBd((subcommand) =>
      subcommand === "list"
        ? {
            code: 0,
            stdout: JSON.stringify([
              issue("demo-stale", { updated_at: daysAgo(9) }),
              issue("demo-held", { updated_at: daysAgo(9), assignee: "other-agent" }),
              issue("demo-unnamed", { updated_at: daysAgo(9) }),
              issue("demo-fresh"),
            ]),
          }
        : { code: 0, stdout: "[]" },
    );
    return Effect.gen(function* () {
      yield* TestClock.setTime(NOW);
      const tasks = yield* BeadsTasks.BeadsTasks;
      const stale = BeadsTaskId.make("demo-stale");
      const held = BeadsTaskId.make("demo-held");
      const fresh = BeadsTaskId.make("demo-fresh");
      const result = yield* tasks.deferStale({ directory: DIR, taskIds: [stale, held, fresh] });
      assert.deepStrictEqual(result, { deferred: [stale], skipped: [held, fresh] });
      assert.deepStrictEqual(bd.calls.slice(2), [
        [
          ...prefix("z3code"),
          "update",
          "demo-stale",
          "--if-status",
          "blocked",
          "--if-assignee",
          "",
          "--status",
          "deferred",
        ],
      ]);
    }).pipe(Effect.provide(bd.layer));
  });

  it.effect("turns on for a project with its own beads database before the configured one", () => {
    const bd = fakeBd(() => ({ code: 0 }));
    return Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const tasks = yield* BeadsTasks.BeadsTasks;
      const withDatabase = yield* fileSystem.makeTempDirectoryScoped({ prefix: "beads-own-" });
      const withoutDatabase = yield* fileSystem.makeTempDirectoryScoped({ prefix: "beads-none-" });
      yield* fileSystem.makeDirectory(path.join(withDatabase, ".beads"));
      assert.deepStrictEqual(
        yield* tasks.resolveDirectory({ configuredDirectory: DIR, projectRoot: withDatabase }),
        Option.some({ directory: withDatabase, source: "project" as const }),
      );
      assert.deepStrictEqual(
        yield* tasks.resolveDirectory({ configuredDirectory: DIR, projectRoot: withoutDatabase }),
        Option.some({ directory: path.resolve(DIR), source: "configured" as const }),
      );
      assert.deepStrictEqual(
        yield* tasks.resolveDirectory({ configuredDirectory: "", projectRoot: withoutDatabase }),
        Option.none(),
      );
      // A relative directory would follow the server's working directory, so it counts as unset.
      assert.deepStrictEqual(
        yield* tasks.resolveDirectory({
          configuredDirectory: "tasks",
          projectRoot: withoutDatabase,
        }),
        Option.none(),
      );
      assert.deepStrictEqual(bd.calls, []);
    }).pipe(Effect.provide(Layer.merge(bd.layer, NodeServices.layer)), Effect.scoped);
  });
});
