import { useDraggable } from "@dnd-kit/core";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentThreadSearchMatch } from "@t3tools/client-runtime/state/thread-search";
import { resolveThreadActivityTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import { resolveThreadState, THREAD_STATES } from "@t3tools/client-runtime/state/thread-status";
import type {
  ContextMenuSource,
  EnvironmentMachineKind,
  ScopedThreadRef,
} from "@t3tools/contracts";
import { useMessages } from "gt-react";
import { memo, useState } from "react";

import { cn } from "~/lib/utils";
import { contextMenuSourceOf } from "../../contextMenuSource";
import { useThreadShell } from "../../state/entities";
import { useThreadRunningTerminalIds } from "../../state/terminalSessions";
import type { SidebarThreadSummary } from "../../types";
import { useUiStateStore } from "../../uiStateStore";
import { makeWorkspaceFileDropHandlers } from "../chat/workspaceFileDrop";
import { ProjectFavicon } from "../ProjectFavicon";
import {
  resolveSidebarRowAccessibility,
  resolveThreadLastVisitedAt,
  setFileDragActive,
  useSidebarRowSubscriptionLease,
} from "../Sidebar.logic";
import { ThreadHoverCardTrigger } from "../ThreadHoverCard";
import { ThreadSearchMatchExcerpt } from "../ThreadSearchMatch";
import { ThreadStateSlot } from "../ThreadStateMark";
import {
  SidebarRowSlot,
  SidebarRowTitle,
  sidebarRowBox,
  sidebarRowSurfaceClassName,
} from "./SidebarRowParts";
import { type SidebarProviderEntry, SidebarThreadCard } from "./SidebarThreadCard";
import { useSidebarCheckout } from "./useSidebarCheckout";

const scrollHighlightedResultIntoView = (node: HTMLLIElement | null) => {
  node?.scrollIntoView({ block: "nearest" });
};

/** A thread found by the search box. The words that matched take the project's place under it. */
export const SidebarSearchResultRow = memo(function SidebarSearchResultRow(props: {
  thread: SidebarThreadSummary;
  project: EnvironmentProject | null;
  projectIconFallbacks?: ReadonlyArray<EnvironmentProject> | undefined;
  projectDisplayName: string | null;
  environmentLabel: string | null;
  environmentMachine: EnvironmentMachineKind;
  providerEntryByInstanceId: ReadonlyMap<string, SidebarProviderEntry>;
  isHighlighted: boolean;
  scrollIntoView: boolean;
  isRouteActive: boolean;
  resultId: string;
  searchMatch: EnvironmentThreadSearchMatch | null;
  searchQuery: string;
  /** The query `searchMatch` was found for, which lags `searchQuery` while a search runs. */
  searchMatchQuery?: string;
  onHighlight: () => void;
  onSelect: () => void;
  onContextMenu: (
    threadRef: ScopedThreadRef,
    position: { x: number; y: number },
    source: ContextMenuSource,
  ) => void;
  onFileDropThreads: (threadRef: ScopedThreadRef, files: File[]) => void;
}) {
  const messages = useMessages();
  const thread =
    useThreadShell(scopeThreadRef(props.thread.environmentId, props.thread.id)) ?? props.thread;
  const threadRef = scopeThreadRef(thread.environmentId, thread.id);
  const threadKey = scopedThreadKey(threadRef);
  const localLastVisitedAt = useUiStateStore((store) => store.threadLastVisitedAtById[threadKey]);
  const state = resolveThreadState({
    ...thread,
    lastVisitedAt: resolveThreadLastVisitedAt(thread.lastVisitedAt, localLastVisitedAt),
  });
  const accessibility = resolveSidebarRowAccessibility({
    title: thread.title,
    statusLabel: state === "read" ? null : messages(THREAD_STATES[state].label),
    projectDisplayName: props.projectDisplayName,
    isActive: props.isRouteActive,
  });
  // Results only drag out as chat context; the row keeps its own listbox attributes.
  const { listeners: dragListeners, setNodeRef: setDragNodeRef } = useDraggable({ id: threadKey });
  const { leaseLiveStatus, rowRef: leaseRowRef } = useSidebarRowSubscriptionLease(
    props.isHighlighted || props.isRouteActive,
  );
  const rowRef = (row: HTMLElement | null) => {
    setDragNodeRef(row);
    return leaseRowRef(row);
  };
  const { checkoutThread, onOtherBranch } = useSidebarCheckout(
    thread,
    props.project,
    leaseLiveStatus,
  );
  const projectIconFallbacks = props.projectIconFallbacks ?? [];
  const runningTerminalIds = useThreadRunningTerminalIds({
    environmentId: thread.environmentId,
    threadId: thread.id,
  });
  const [isFileDragOver, setIsFileDragOver] = useState(false);
  const onFileDropThreads = props.onFileDropThreads;
  const fileDropHandlers = makeWorkspaceFileDropHandlers({
    setDragActive: (active) => setFileDragActive(setIsFileDragOver, active),
    addFiles: (files) => {
      onFileDropThreads(threadRef, files);
    },
    addFolders: () => {},
  });
  const box = sidebarRowBox({ titleLines: 1, otherLines: 1 });
  return (
    <li
      ref={props.scrollIntoView ? scrollHighlightedResultIntoView : undefined}
      role="presentation"
      className={box.itemClassName}
      {...fileDropHandlers}
    >
      <ThreadHoverCardTrigger
        card={
          <SidebarThreadCard
            thread={checkoutThread}
            state={state}
            project={props.project}
            projectIconFallbacks={projectIconFallbacks}
            projectDisplayName={props.projectDisplayName}
            environmentLabel={props.environmentLabel}
            environmentMachine={props.environmentMachine}
            providerEntryByInstanceId={props.providerEntryByInstanceId}
            onOtherBranch={onOtherBranch}
            terminalCount={runningTerminalIds.length}
          />
        }
        render={
          <button
            ref={rowRef}
            id={props.resultId}
            type="button"
            role="option"
            tabIndex={-1}
            aria-selected={props.isHighlighted}
            aria-current={accessibility.current}
            aria-label={accessibility.label}
            {...dragListeners}
            onMouseMove={props.onHighlight}
            // Focus stays in the search box, as for Enter. A focused result would lose focus as
            // the results close, and its recovery scrolls the list away from the opened thread.
            // dnd-kit ignores a prevented press, so the drag listener runs first.
            onPointerDown={(event) => {
              dragListeners?.onPointerDown?.(event);
              event.preventDefault();
            }}
            onClick={props.onSelect}
            onContextMenu={(event) => {
              event.preventDefault();
              props.onContextMenu(
                threadRef,
                { x: event.clientX, y: event.clientY },
                contextMenuSourceOf(event),
              );
            }}
            className={cn(
              sidebarRowSurfaceClassName({
                filled: props.isHighlighted || props.isRouteActive || isFileDragOver,
              }),
              isFileDragOver && "ring-2 ring-inset ring-ring",
            )}
          />
        }
      >
        <div className={box.contentClassName} style={box.contentStyle}>
          <div className="flex h-5 min-w-0 items-center">
            <SidebarRowTitle
              title={thread.title}
              emphasized={THREAD_STATES[state].emphasized}
              open={props.isHighlighted || props.isRouteActive}
              regenerating={thread.titleRegeneration != null}
              className="flex-1"
            />
          </div>
          <div className="mt-0.5 flex h-4 min-w-0 items-center gap-1.5 text-xs text-secondary-label">
            {props.project ? (
              <ProjectFavicon
                project={props.project}
                fallbackProjects={projectIconFallbacks}
                className="size-3.5 shrink-0"
              />
            ) : null}
            {props.searchMatch ? (
              <ThreadSearchMatchExcerpt
                match={{
                  source: props.searchMatch.source,
                  snippet: props.searchMatch.snippet,
                  query: props.searchMatchQuery ?? props.searchQuery,
                }}
              />
            ) : (
              <span className="min-w-0 truncate">{props.projectDisplayName}</span>
            )}
            <SidebarRowSlot
              status={
                <ThreadStateSlot
                  thread={thread}
                  state={state}
                  timestamp={resolveThreadActivityTimestamp(thread)}
                />
              }
              controls={null}
              jumpLabel={null}
            />
          </div>
        </div>
      </ThreadHoverCardTrigger>
    </li>
  );
});
