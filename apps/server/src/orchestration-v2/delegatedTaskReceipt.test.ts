import { assert, it } from "@effect/vitest";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts";

import { buildTaskReceipt, taskReceiptText } from "./delegatedTaskReceipt.ts";

const receiptOf = (...items: ReadonlyArray<object>) =>
  buildTaskReceipt(
    items.map((item) => ({
      status: "completed",
      ...item,
    })) as unknown as ReadonlyArray<OrchestrationV2TurnItem>,
  );
const edit = (fileName: string, rest: object = {}) => ({ type: "file_change", fileName, ...rest });
const command = (input: string, rest: object = {}) => ({
  type: "command_execution",
  input,
  ...rest,
});
const patch = (path: string) => `--- a/${path}\n+++ b/${path}\n@@ -1,2 +1,3 @@\n a\n-b\n+c\n+d\n`;

it("adds up a file's edits and leaves a total unknown when an edit has no count", () => {
  const receipt = receiptOf(
    edit("a.ts", { additions: 3, deletions: 1 }),
    edit("a.ts", { diffStr: patch("a.ts") }),
    edit("b.ts", { diffStr: patch("b.ts") }),
    edit("b.ts"),
    edit("cut.ts", { diffStr: `${patch("cut.ts")}\n… output truncated for transport` }),
    edit("refused.ts", { status: "failed" }),
    edit("c.ts", {
      changes: [
        { operation: "update", path: "c.ts" },
        { operation: "update", path: "d.ts" },
      ],
      diffStr: patch("c.ts") + patch("d.ts"),
    }),
  );
  assert.deepEqual(receipt?.files, [
    { path: "a.ts", additions: 5, deletions: 2 },
    { path: "b.ts" },
    { path: "cut.ts" },
    { path: "c.ts", additions: 2, deletions: 1 },
    { path: "d.ts", additions: 2, deletions: 1 },
  ]);
});

it("reports exit codes, or the recorded status when there is none, and skips what is no command run", () => {
  const receipt = receiptOf(
    command("tail -f log", { monitor: true }),
    command("Preparing workspace"),
    command("rm x", { status: "cancelled", toolNonExecutionKind: "declined" }),
    command("one", { exitCode: 0 }),
    command("two", { exitCode: 2 }),
    command("three", { status: "failed" }),
    command("four\n  --flag"),
    command("five", { status: "running" }),
    command("six", { exitCode: 0 }),
  );
  assert.deepEqual([receipt?.commandCount, receipt?.failedCommandCount], [6, 2]);
  assert.deepEqual(taskReceiptText(receipt!).split("\n").slice(-6), [
    "Commands: 6 (2 failed; last 5)",
    "- [exit 2] two",
    "- [failed] three",
    "- [completed] four --flag",
    "- [running] five",
    "- [exit 0] six",
  ]);
  assert.isUndefined(receiptOf(command("tail -f log", { monitor: true })));
});

it("fits in 1 KB with whole characters when every path and command is long", () => {
  const receipt = receiptOf(
    ...Array.from({ length: 11 }, (_, index) =>
      edit(`/项目/${"很长的目录😀/".repeat(20)}文件${index}.ts`, {
        additions: 100_000,
        deletions: 100_000,
      }),
    ),
    ...Array.from({ length: 7 }, () =>
      command(`echo ${"测试😀".repeat(100)}`, { exitCode: 3_221_225_786 }),
    ),
  )!;
  const text = taskReceiptText(receipt);
  assert.isAtMost(Buffer.byteLength(text), 1_024);
  assert.isTrue(text.isWellFormed());
  assert.notInclude(text, "\uFFFD");
  assert.equal(receipt.files.length, 8);
  assert.isTrue(receipt.files[0]?.path.endsWith("文件0.ts"));
  assert.equal(receipt.commands.length, 5);
  assert.include(text, "- and 3 more");
  assert.equal(receiptOf(command("x".repeat(500)))?.commands[0]?.command.length, 120);
});
