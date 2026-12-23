import {
  NonNegativeInt,
  type OrchestrationV2Run,
  type OrchestrationV2TaskReceipt,
  type OrchestrationV2TurnItem,
} from "@t3tools/contracts";
import { runRanAfter } from "@t3tools/shared/orchestrationV2ThreadError";
import { parsePatch } from "diff";

import type { ProjectionRecordFilter } from "./ProjectionStore.ts";
import { WORKSPACE_PREPARATION_INPUT } from "./threadHistoryPaging.ts";

const MAX_RECEIPT_BYTES = 1_024;
const MAX_FILES = 8;
const MAX_COMMANDS = 5;
const MAX_COMMAND_CHARS = 120;
/** Tried in order until the receipt fits; every entry at the last cap is under the limit. */
const ENTRY_BYTE_CAPS = [360, 240, 160, 120, 80, 60, 40];

type FileChangeItem = Extract<OrchestrationV2TurnItem, { type: "file_change" }>;
type CommandItem = Extract<OrchestrationV2TurnItem, { type: "command_execution" }>;
type LineCounts = Pick<OrchestrationV2TaskReceipt["files"][number], "additions" | "deletions">;

/** Reads what a receipt is built from. `taskRuns` are a follow-up task's runs, empty for the original task. */
export function receiptItemsFilter(
  childRuns: ReadonlyArray<OrchestrationV2Run>,
  taskRuns: ReadonlyArray<OrchestrationV2Run>,
  resultRun: OrchestrationV2Run,
) {
  const runs =
    taskRuns.length > 0
      ? taskRuns
      : childRuns.filter(
          (run) => run.delegatedTaskId === undefined && !runRanAfter(run, resultRun),
        );
  return {
    turnItemRunIds: runs.filter((run) => run.status !== "rolled_back").map((run) => run.id),
    turnItemTypes: ["file_change", "command_execution"],
    omitTurnItemBodies: true,
  } satisfies ProjectionRecordFilter;
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function clip(
  text: string,
  options: { readonly maxBytes: number; readonly maxChars?: number; readonly keepEnd?: boolean },
): string {
  const maxChars = options.maxChars ?? Number.POSITIVE_INFINITY;
  if (text.length <= maxChars && Buffer.byteLength(text) <= options.maxBytes) return text;
  const characters = options.keepEnd ? Array.from(text).toReversed() : text;
  const kept: Array<string> = [];
  let bytes = Buffer.byteLength("…");
  let length = 1;
  for (const character of characters) {
    bytes += Buffer.byteLength(character);
    length += character.length;
    if (bytes > options.maxBytes || length > maxChars) break;
    kept.push(character);
  }
  return options.keepEnd ? `…${kept.toReversed().join("")}` : `${kept.join("")}…`;
}

/** Counts for each path from a stored diff, or none when it was cut for storage or is not their patch. */
function diffLineCounts(
  diff: string | undefined,
  paths: ReadonlyArray<string>,
): ReadonlyArray<LineCounts> {
  if (diff === undefined) return [];
  try {
    const files = parsePatch(diff);
    const matches = files.every(
      ({ hunks, oldFileName, newFileName }, index) =>
        hunks.length > 0 &&
        (paths.length === 1 ||
          [oldFileName, newFileName].some((name) => name?.endsWith(paths[index]!))),
    );
    if (files.length !== paths.length || !matches) return [];
    return files.map((file) => {
      const lines = file.hunks.flatMap((hunk) => hunk.lines);
      return {
        additions: NonNegativeInt.make(lines.filter((line) => line.startsWith("+")).length),
        deletions: NonNegativeInt.make(lines.filter((line) => line.startsWith("-")).length),
      };
    });
  } catch {
    return [];
  }
}

function fileEdits(item: FileChangeItem): ReadonlyArray<{ path: string } & LineCounts> {
  const paths = item.changes?.length ? item.changes.map((change) => change.path) : [item.fileName];
  const counts =
    paths.length === 1 && (item.additions !== undefined || item.deletions !== undefined)
      ? [{ additions: item.additions, deletions: item.deletions }]
      : diffLineCounts(item.diffStr, paths);
  return paths.map((path, index) => ({ path, ...counts[index] }));
}

/** An edit without a count leaves the file's total unknown rather than too low. */
function sum(left: number | undefined, right: number | undefined): LineCounts["additions"] {
  return left === undefined || right === undefined ? undefined : NonNegativeInt.make(left + right);
}

function lineCounts({ additions, deletions }: LineCounts): LineCounts {
  return {
    ...(additions === undefined ? {} : { additions }),
    ...(deletions === undefined ? {} : { deletions }),
  };
}

/** Undefined when the task's edit tools changed no file and it ran no command. */
export function buildTaskReceipt(
  items: ReadonlyArray<OrchestrationV2TurnItem>,
): OrchestrationV2TaskReceipt | undefined {
  const files = new Map<string, LineCounts>();
  for (const item of items) {
    if (item.type !== "file_change" || item.status !== "completed") continue;
    for (const { path, ...edit } of fileEdits(item)) {
      const earlier = files.get(path);
      files.set(
        path,
        earlier === undefined
          ? edit
          : {
              additions: sum(earlier.additions, edit.additions),
              deletions: sum(earlier.deletions, edit.deletions),
            },
      );
    }
  }
  const commands = items.filter(
    (item): item is CommandItem =>
      item.type === "command_execution" &&
      item.monitor !== true &&
      item.toolNonExecutionKind === undefined &&
      item.input !== WORKSPACE_PREPARATION_INPUT,
  );
  if (files.size === 0 && commands.length === 0) return undefined;

  const receiptAt = (maxBytes: number): OrchestrationV2TaskReceipt => ({
    files: [...files].slice(0, MAX_FILES).map(([path, counts]) => ({
      path: clip(oneLine(path), { maxBytes, keepEnd: true }),
      ...lineCounts(counts),
    })),
    fileCount: NonNegativeInt.make(files.size),
    commands: commands.slice(-MAX_COMMANDS).map((item) => ({
      command: clip(oneLine(item.input), { maxBytes, maxChars: MAX_COMMAND_CHARS }),
      status: item.status,
      ...(item.exitCode === undefined ? {} : { exitCode: item.exitCode }),
    })),
    commandCount: NonNegativeInt.make(commands.length),
    failedCommandCount: NonNegativeInt.make(
      commands.filter(
        (item) => item.status === "failed" || (item.exitCode !== undefined && item.exitCode !== 0),
      ).length,
    ),
  });
  const receipts = ENTRY_BYTE_CAPS.map(receiptAt);
  return (
    receipts.find((receipt) => Buffer.byteLength(taskReceiptText(receipt)) <= MAX_RECEIPT_BYTES) ??
    receipts.at(-1)
  );
}

export function taskReceiptText(receipt: OrchestrationV2TaskReceipt): string {
  const { files, fileCount, commands, commandCount, failedCommandCount } = receipt;
  const omittedFiles = fileCount - files.length;
  const shown = commandCount > commands.length ? `; last ${commands.length}` : "";
  return [
    `Recorded by z3code. Files changed by its edit tools (edits made by commands are not included): ${fileCount}`,
    ...files.map(
      ({ path, additions, deletions }) =>
        `- ${path}${additions === undefined ? "" : ` +${additions}`}${deletions === undefined ? "" : ` -${deletions}`}`,
    ),
    ...(omittedFiles > 0 ? [`- and ${omittedFiles} more`] : []),
    `Commands: ${commandCount} (${failedCommandCount} failed${shown})`,
    ...commands.map(
      ({ command, status, exitCode }) =>
        `- [${exitCode === undefined ? status : `exit ${exitCode}`}] ${command}`,
    ),
  ].join("\n");
}
