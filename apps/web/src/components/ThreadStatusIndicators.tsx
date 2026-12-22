import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { resolveThreadState } from "@t3tools/client-runtime/state/thread-status";
import { resolveEnvironmentMachineKind, type ScopedThreadRef } from "@t3tools/contracts";
import { part, plural, useGT } from "gt-react";
import { FolderGit2Icon, TerminalIcon } from "lucide-react";

import { revealThreadTerminal } from "../lib/revealThreadTerminal";
import { useEnvironment, usePrimaryEnvironmentId } from "../state/environments";
import { useThreadRunningTerminalIds } from "../state/terminalSessions";
import type { SidebarThreadSummary } from "../types";
import { useUiStateStore } from "../uiStateStore";
import { formatWorktreePathForDisplay } from "../worktreeCleanup";
import { EnvironmentMachineIcon } from "./EnvironmentMachineIcon";
import { preloadThreadTerminalDrawer } from "./PersistentThreadTerminals";
import { resolveThreadLastVisitedAt } from "./Sidebar.logic";
import { ThreadStateMark } from "./ThreadStateMark";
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

/** A thread's dot or icon before its title, for lists outside the sidebar. */
export function ThreadRowLeadingStatus({ thread }: { thread: SidebarThreadSummary }) {
  const localLastVisitedAt = useUiStateStore(
    (store) =>
      store.threadLastVisitedAtById[
        scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id))
      ],
  );
  return (
    <ThreadStateMark
      labelled
      state={resolveThreadState({
        ...thread,
        lastVisitedAt: resolveThreadLastVisitedAt(thread.lastVisitedAt, localLastVisitedAt),
      })}
    />
  );
}

export function ThreadRowTrailingStatus({ thread }: { thread: SidebarThreadSummary }) {
  const gt = useGT();
  const runningTerminalIds = useThreadRunningTerminalIds({
    environmentId: thread.environmentId,
    threadId: thread.id,
  });
  const environment = useEnvironment(thread.environmentId);
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const environmentLabel =
    thread.environmentId === primaryEnvironmentId
      ? null
      : (environment?.label ?? gt({ context: "machine location" })`Remote`);
  const terminalLabel = runningTerminalIds.length > 0 ? gt`Terminal process running` : null;
  if (terminalLabel === null && environmentLabel === null) return null;

  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-icon-muted">
      {terminalLabel ? (
        <SharedTooltipTrigger
          render={<span role="img" aria-label={terminalLabel} className="inline-flex" />}
          label={terminalLabel}
        >
          <TerminalIcon className="size-3.5" />
        </SharedTooltipTrigger>
      ) : null}
      {environmentLabel ? (
        <SharedTooltipTrigger
          render={<span role="img" aria-label={environmentLabel} className="inline-flex" />}
          label={environmentLabel}
        >
          <EnvironmentMachineIcon
            kind={resolveEnvironmentMachineKind(environment?.serverConfig ?? null)}
            className="size-3.5"
          />
        </SharedTooltipTrigger>
      ) : null}
    </span>
  );
}
