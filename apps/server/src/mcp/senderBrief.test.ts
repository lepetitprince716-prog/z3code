import { assert, describe, it } from "@effect/vitest";
import {
  GitCommandError,
  type OrchestrationV2ProjectedTurnItem,
  ThreadId,
  type VcsStatusLocalResult,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import { TestClock } from "effect/testing";

import type { ProjectionTimelinePageOptions } from "../orchestration-v2/ProjectionStore.ts";
import { captureSenderBrief, SENDER_BRIEF_MAX_BYTES } from "./senderBrief.ts";

const threadId = ThreadId.make("thread:sender");

type Row = { readonly type: string; readonly [field: string]: unknown };
const userMessage = (text: string, createdBy = "user"): Row => ({
  type: "user_message",
  text,
  createdBy,
  creationSource: createdBy === "user" ? "web" : "mcp",
  attachments: [],
});
const command = (input: string, fields: object): Row => ({
  type: "command_execution",
  input,
  ...fields,
});

const timeline =
  (rows: ReadonlyArray<Row>) =>
  (_threadId: ThreadId, { view, beforePosition, limit }: ProjectionTimelinePageOptions) =>
    Effect.sync(() => {
      const matching = rows
        .map((item, position) => ({ item, position }))
        .filter(
          ({ item, position }) =>
            position < beforePosition! &&
            (view === "activity" || item.type !== "command_execution"),
        );
      return {
        items: matching.slice(-limit) as unknown as ReadonlyArray<OrchestrationV2ProjectedTurnItem>,
        totalItems: rows.length,
        hasMore: false,
        hasEarlier: matching.length > limit,
      };
    });

const gitStatus = (
  files: ReadonlyArray<string>,
  overrides: Partial<VcsStatusLocalResult> = {},
): VcsStatusLocalResult => ({
  isRepo: true,
  hasPrimaryRemote: false,
  isDefaultRef: false,
  refName: "feature/login",
  hasWorkingTreeChanges: files.length > 0,
  workingTree: {
    files: files.map((path) => ({ path, insertions: 3, deletions: 1 })),
    insertions: files.length * 3,
    deletions: files.length,
  },
  ...overrides,
});

const capture = (options: {
  readonly rows?: ReadonlyArray<Row>;
  readonly status?: Effect.Effect<VcsStatusLocalResult, GitCommandError>;
  readonly ownWorktree?: boolean;
  readonly cwd?: string;
}) =>
  captureSenderBrief(
    {
      threads: { getTimelinePage: timeline(options.rows ?? []) },
      vcsStatus: { refreshLocalStatus: () => options.status ?? Effect.succeed(gitStatus([])) },
      git: { resolveCommit: () => Effect.succeed({ commitSha: "0123456789abcdef" }) },
    },
    {
      threadId,
      cwd: options.cwd ?? "/work/acme",
      ownWorktree: options.ownWorktree ?? false,
    },
  );

const conversation = [
  userMessage("Fix the login page."),
  command("vp test run login", { status: "failed", exitCode: 1 }),
  userMessage("A child finished.", "agent"),
  userMessage("/compact"),
  command("vp dev", { status: "running" }),
];
const requestLine =
  'User\'s latest request there: thread_read {"threadId":"thread:sender","afterPosition":-1}';
const commandLine = "Sender's last finished command (exit 1): vp test run login";

describe("captureSenderBrief", () => {
  it.effect.each([
    {
      name: "shared folder with changes",
      options: { status: Effect.succeed(gitStatus(["a.ts", "b.ts"])) },
      checkout: [
        "Folder you share with the sender: /work/acme, branch feature/login, commit 0123456789",
        "Uncommitted changes: 2 files (+6 -2): a.ts, b.ts",
      ],
    },
    {
      name: "clean shared folder on a detached HEAD",
      options: { status: Effect.succeed(gitStatus([], { refName: null })) },
      checkout: [
        "Folder you share with the sender: /work/acme, commit 0123456789",
        "Uncommitted changes: none",
      ],
    },
    {
      name: "separate worktree with more changes than it names",
      options: {
        ownWorktree: true,
        status: Effect.succeed(gitStatus(["1", "2", "3", "4", "5", "6", "7", "8"])),
      },
      checkout: [
        "Sender's folder: /work/acme, branch feature/login, commit 0123456789. You have a separate worktree that starts from the commit.",
        "Uncommitted changes missing from your worktree: 8 files (+24 -8): 1, 2, 3, 4, 5, 6, 2 more",
      ],
    },
    {
      name: "folder outside git",
      options: { status: Effect.succeed(gitStatus([], { isRepo: false })) },
      checkout: [],
    },
    {
      name: "unreadable status",
      options: {
        status: Effect.fail(
          new GitCommandError({
            operation: "test",
            command: "git status",
            cwd: "/work/acme",
            detail: "index.lock exists",
          }),
        ),
      },
      checkout: [],
    },
  ])("describes a $name", ({ options, checkout }) =>
    Effect.gen(function* () {
      const brief = yield* capture({ ...options, rows: conversation });
      assert.deepEqual(brief?.split("\n"), [requestLine, ...checkout, commandLine]);
    }),
  );

  it.effect("gives up on a status that never answers and keeps the rest", () =>
    Effect.gen(function* () {
      const fiber = yield* capture({ rows: conversation, status: Effect.never }).pipe(
        Effect.forkChild({ startImmediately: true }),
      );
      yield* TestClock.adjust("2 seconds");
      assert.equal(yield* Fiber.join(fiber), `${requestLine}\n${commandLine}`);
    }),
  );

  it.effect("finds a request older than one page and points just before it", () =>
    Effect.gen(function* () {
      const brief = yield* capture({
        rows: [
          { type: "assistant_message" },
          { type: "assistant_message" },
          userMessage("Keep going overnight."),
          ...Array.from({ length: 250 }, () => ({ type: "assistant_message" })),
        ],
      });
      assert.include(brief, '"afterPosition":1}');
    }),
  );

  it.effect("stays within its byte limit and keeps every fact on one line", () =>
    Effect.gen(function* () {
      const brief = yield* capture({
        cwd: `/work/${"目录".repeat(40)}`,
        rows: [
          userMessage("Go."),
          command(`cat <<'E'\n${"长".repeat(5_000)}\nE`, { status: "completed" }),
        ],
        status: Effect.succeed(
          gitStatus(Array.from({ length: 9 }, (_, index) => `${"路径".repeat(20)}\n${index}`)),
        ),
      });
      assert.isAtMost(Buffer.byteLength(brief ?? "", "utf8"), SENDER_BRIEF_MAX_BYTES);
      const lines = brief?.split("\n") ?? [];
      assert.isTrue(lines.every((line) => /^(User's|Folder|Uncommitted|Sender's)/.test(line)));
      assert.match(lines[2] ?? "", /^Uncommitted changes: 9 files .* more$/);
    }),
  );
});
