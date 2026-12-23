import type { ScopedThreadRef } from "@t3tools/contracts";
import { part, plural, useGT } from "gt-react";
import { FolderGit2Icon, TerminalIcon } from "lucide-react";

import { revealThreadTerminal } from "../lib/revealThreadTerminal";
import type { SidebarThreadSummary } from "../types";
import { formatWorktreePathForDisplay } from "../worktreeCleanup";
import { preloadThreadTerminalDrawer } from "./PersistentThreadTerminals";
import { Button } from "./ui/button";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";

export function ThreadTerminalStatusButton({
  threadRef,
  terminalIds,
  onThreadActivate,
}: {
  threadRef: ScopedThreadRef;
  terminalIds: readonly string[];
  onThreadActivate: (threadRef: ScopedThreadRef) => void;
}) {
  const gt = useGT();
  const terminalId = terminalIds[0];
  if (terminalId === undefined) return null;
  const label = gt`${plural(
    { count: terminalIds.length },
    {
      one: part`${{ count: terminalIds.length }} terminal process running. Open terminal`,
      other: part`${{ count: terminalIds.length }} terminal processes running. Open terminal`,
    },
  )}`;
  return (
    <SharedTooltipTrigger
      render={
        <Button
          size="icon-tiny"
          variant="ghost-muted"
          tabIndex={-1}
          aria-label={label}
          data-testid={`sidebar-terminal-status-${threadRef.threadId}`}
          onPointerEnter={preloadThreadTerminalDrawer}
          onFocus={preloadThreadTerminalDrawer}
          onPointerDown={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            revealThreadTerminal(threadRef, terminalId);
            onThreadActivate(threadRef);
          }}
        />
      }
      label={label}
    >
      <TerminalIcon className="size-3.5" />
    </SharedTooltipTrigger>
  );
}

export function ThreadWorktreeIndicator({
  thread,
}: {
  thread: Pick<SidebarThreadSummary, "id" | "branch" | "worktreePath">;
}) {
  const gt = useGT();
  const worktreePath = thread.worktreePath?.trim();
  if (!worktreePath) {
    return null;
  }

  const displayPath = formatWorktreePathForDisplay(worktreePath);
  const tooltip = thread.branch
    ? gt`Worktree: ${{ path: displayPath }} (${{ branch: thread.branch }})`
    : gt`Worktree: ${{ path: displayPath }}`;

  return (
    <SharedTooltipTrigger
      render={
        <span
          role="img"
          aria-label={tooltip}
          data-testid={`thread-worktree-${thread.id}`}
          className="inline-flex items-center justify-center"
        />
      }
      side="top"
      label={tooltip}
    >
      <FolderGit2Icon className="size-3.5 shrink-0 text-icon-muted" />
    </SharedTooltipTrigger>
  );
}
