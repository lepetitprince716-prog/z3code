import { commandDisplayText } from "./commandLabel.ts";
import { formatWorkspaceRelativePath } from "./filePathDisplay.ts";
import { classifyToolActivity, collectToolFilePaths } from "./toolActivity.ts";

/**
 * The server counts matches, since a client holds only part of a long thread, and the client marks
 * them. Both read this text, so it leaves out words a client translates around a path or command.
 */
export type ThreadFindStep =
  | { readonly type: "command_execution"; readonly input: string }
  | {
      readonly type: "file_change";
      readonly fileName: string;
      readonly changes?: ReadonlyArray<{ readonly path: string }> | undefined;
    }
  | {
      readonly type: "dynamic_tool";
      readonly toolName?: string | null | undefined;
      readonly input: unknown;
    };

/** The command a step ran, or the first file it read or changed; null for every other tool. */
export function threadFindStepText(
  step: ThreadFindStep,
  workspaceRoot: string | undefined,
): string | null {
  switch (step.type) {
    case "command_execution":
      return commandDisplayText(step.input) || null;
    case "file_change":
      return formatWorkspaceRelativePath(step.changes?.[0]?.path ?? step.fileName, workspaceRoot);
    case "dynamic_tool": {
      const { toolName, input } = step;
      const action = classifyToolActivity({
        itemType: "dynamic_tool_call",
        data: { toolName: toolName ?? undefined, input },
      });
      const path = action === "read" ? collectToolFilePaths({ input })[0] : undefined;
      return path === undefined ? null : formatWorkspaceRelativePath(path, workspaceRoot);
    }
  }
}

/** A changed file as its row reads: the name, then the folder. */
export function threadFindChangedFileText(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash > 0 ? `${path.slice(slash + 1)} ${path.slice(0, slash)}` : path.slice(slash + 1);
}
