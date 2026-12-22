import { useAtomValue } from "@effect/atom-react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { resolveThreadProviderStack } from "@t3tools/client-runtime/state/models";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { asLaunchingThread } from "@t3tools/client-runtime/state/thread-inbox";
import {
  canSnooze,
  hasQueuedTurnStart,
  QUEUED_TURN_START_GRACE_MS,
} from "@t3tools/client-runtime/state/thread-settled";
import {
  resolveSettledThreadTimestamp,
  resolveThreadActivityTimestamp,
} from "@t3tools/client-runtime/state/thread-sort";
import { resolveThreadState, THREAD_STATES } from "@t3tools/client-runtime/state/thread-status";
import {
  AuthOrchestrationOperateScope,
  type ContextMenuSource,
  type EnvironmentId,
  type EnvironmentMachineKind,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import type { TimestampFormat } from "@t3tools/contracts/settings";
import { n, part, plural, T, useGT, useMessages } from "gt-react";
import {
  AlarmClockOffIcon,
  BotIcon,
  CheckIcon,
  CircleCheckIcon,
  ClockIcon,
  GitBranchIcon,
  PinIcon,
  PinOffIcon,
  SquarePenIcon,
  Undo2Icon,
  XIcon,
} from "lucide-react";
import {
  Fragment,
  memo,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useRef,
  useState,
} from "react";

import { useDeadlinePassed } from "~/hooks/useDeadline";
import { cn } from "~/lib/utils";
import { useThreadHasUnsentDraft } from "../../composerDraftStore";
import { contextMenuSourceOf } from "../../contextMenuSource";
import { discardComposerDraft } from "../../lib/discardComposerDraft";
import { shouldShowInstanceBadge } from "../../providerInstances";
import { useThreadShell } from "../../state/entities";
import {
  readEnvironmentScope,
  useEnvironmentScope,
  useEnvironmentScopeDenied,
} from "../../state/session";
import { useThreadRunningTerminalIds } from "../../state/terminalSessions";
import { threadEnvironment } from "../../state/threads";
import { useThreadSelectionStore } from "../../threadSelectionStore";
import { parseTimestampDate } from "../../timestampFormat";
import type { SidebarThreadSummary } from "../../types";
import { useUiStateStore } from "../../uiStateStore";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { makeWorkspaceFileDropHandlers } from "../chat/workspaceFileDrop";
import { requestCustomSnooze } from "../customSnoozeDialogStore";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import { ProjectFavicon } from "../ProjectFavicon";
import {
  animateSidebarLayoutChanges,
  resolveSidebarRowAccessibility,
  resolveThreadLastVisitedAt,
  setFileDragActive,
  type SidebarDropVerb,
  useSidebarRowSubscriptionLease,
} from "../Sidebar.logic";
import { pickSnoozePreset, resolveSnoozePresets, type SnoozePreset } from "../Sidebar.snooze";
import { ThreadHoverCardTrigger } from "../ThreadHoverCard";
import { ThreadStateMark, ThreadStateSlot } from "../ThreadStateMark";
import { ThreadTerminalStatusButton, ThreadWorktreeIndicator } from "../ThreadStatusIndicators";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuItemDetail, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { MiddleTruncate } from "../ui/middle-truncate";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { useRowMenuOpen } from "./openRowMenu";
import {
  SidebarRowSlot,
  SidebarRowTitle,
  sidebarRowBox,
  sidebarRowSurfaceClassName,
} from "./SidebarRowParts";
import {
  resolveSidebarRowLines,
  SIDEBAR_ROW_VISIBLE_LINES,
  type SidebarRowLayout,
  type SidebarRowToken,
  type SidebarRowVariant,
  type SidebarRowVisibleLine,
  sidebarRowItemFlexClassName,
  sidebarRowLineOf,
  sidebarRowLines,
} from "./sidebarRowLayout";
import {
  resolveSidebarThreadModel,
  type SidebarProviderEntry,
  SidebarThreadCard,
} from "./SidebarThreadCard";
import { SidebarThreadHostPressureIcon } from "./SidebarThreadHostPressure";
import { useSidebarCheckout } from "./useSidebarCheckout";
import { useThreadIntentPrefetch } from "./useThreadIntentPrefetch";

function PendingSyncLabel() {
  return (
    <SharedTooltipTrigger
      render={<span className="text-secondary-label" />}
      label={
        <>
          <T>Waiting to sync with its workstation</T>
        </>
      }
    >
      <T>Pending</T>
    </SharedTooltipTrigger>
  );
}

function SidebarProviderStack(props: {
  thread: SidebarThreadSummary;
  providerEntryByInstanceId: ReadonlyMap<string, SidebarProviderEntry>;
}) {
  const stack = resolveThreadProviderStack(props.thread);
  const currentInstanceId = stack[stack.length - 1]!;
  const currentEntry = props.providerEntryByInstanceId.get(currentInstanceId) ?? null;
  if (currentEntry === null) return null;
  const showInstanceBadge = shouldShowInstanceBadge(
    currentEntry,
    props.providerEntryByInstanceId.values(),
  );
  const current = (
    <ProviderInstanceIcon
      driverKind={currentEntry.driverKind}
      displayName={currentEntry.displayName}
      accentColor={currentEntry.accentColor}
      showBadge={showInstanceBadge}
      size="compact"
    />
  );
  if (stack.length === 1) {
    return <span className="inline-flex shrink-0 items-center">{current}</span>;
  }
  return (
    <span className="inline-flex shrink-0 items-center">
      {stack.slice(0, -1).map((instanceId) => {
        const entry = props.providerEntryByInstanceId.get(instanceId);
        if (entry === undefined) return null;
        return (
          <ProviderInstanceIcon
            key={instanceId}
            // The next icon overlaps this one. The mask cuts a circle around that icon's whole box
            // out of it, in rem so the cut follows the interface font size.
            className="-mr-1.5 [mask-image:radial-gradient(circle_at_0.78125rem_50%,transparent_0.5625rem,black_0.59375rem)]"
            driverKind={entry.driverKind}
            displayName={entry.displayName}
            iconClassName="size-3 grayscale"
          />
        );
      })}
      {current}
    </span>
  );
}

function SnoozeMenuButton(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSnooze: (preset: Pick<SnoozePreset, "snoozedUntil">) => void;
  timestampFormat: TimestampFormat;
  environmentId: EnvironmentId;
}) {
  const { open, onOpenChange, onSnooze, timestampFormat, environmentId } = props;
  const gt = useGT();
  const messages = useMessages();
  const presets = open
    ? // oxlint-disable-next-line react/purity -- Presets are resolved only while the menu is open, so each opening reads a fresh time.
      resolveSnoozePresets(new Date(), timestampFormat, environmentId, messages)
    : [];
  return (
    <Menu open={open} onOpenChange={onOpenChange}>
      <SharedTooltipTrigger
        render={
          <MenuTrigger
            render={
              <Button
                size="icon-micro"
                variant="ghost-muted"
                tabIndex={-1}
                aria-label={gt`Snooze thread`}
                onClick={(event) => event.stopPropagation()}
                onDoubleClick={(event) => event.stopPropagation()}
              />
            }
          />
        }
        label={
          <>
            <T>Snooze thread</T>
          </>
        }
      >
        <ClockIcon className="size-3.5" />
      </SharedTooltipTrigger>
      <MenuPopup side="bottom" align="end">
        {presets.map((preset) => (
          <MenuItem
            key={preset.id}
            onClick={(event) => {
              event.stopPropagation();
              const picked = pickSnoozePreset(presets, preset.id, timestampFormat, environmentId);
              if (picked) onSnooze(picked);
            }}
          >
            {preset.label}
            <MenuItemDetail>{preset.whenLabel}</MenuItemDetail>
          </MenuItem>
        ))}
        {presets.length > 0 ? <MenuSeparator /> : null}
        <MenuItem
          onClick={async (event) => {
            event.stopPropagation();
            const choice = await requestCustomSnooze();
            if (choice) onSnooze(choice);
          }}
        >
          <T>Custom…</T>
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}

type SortableThreadRowBag = Pick<
  ReturnType<typeof useSortable>,
  "listeners" | "setNodeRef" | "transform" | "transition" | "isDragging"
>;

// useSortable memoizes on its `disabled` object, so a fresh one per render
// re-renders every row and marker on each sidebar update.
/**
 * The offset of the group heading being dragged, set on each of its member rows. The heading
 * writes it in the commit that moves it, so the group moves in one frame. On the list, each move
 * would restyle every row.
 */
export const SIDEBAR_GROUP_DRAG_OFFSET = "--sidebar-group-drag-y";
export const SIDEBAR_SORTABLE_DRAG_DISABLED = { draggable: true } as const;
export const SIDEBAR_SORTABLE_DRAG_ENABLED = { draggable: false } as const;

// Takes the row's props rather than a render function: a closure from the
// sidebar body is new on every sidebar render, which rebuilt the bag and
// re-rendered every memoized row with it.
export function SortableThreadRow(
  props: Omit<SidebarThreadRowProps, "sortable"> & {
    sortableId: string;
    sortableDisabled: boolean;
    contextDrag: boolean;
  },
) {
  const { sortableId, sortableDisabled, contextDrag, ...rowProps } = props;
  const canOperateThread = useEnvironmentScope(
    rowProps.thread.environmentId,
    AuthOrchestrationOperateScope,
  );
  const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: sortableId,
    disabled:
      sortableDisabled || !canOperateThread
        ? SIDEBAR_SORTABLE_DRAG_DISABLED
        : SIDEBAR_SORTABLE_DRAG_ENABLED,
    animateLayoutChanges: animateSidebarLayoutChanges,
  });
  // dnd-kit memoizes each field but not the bag, so the memoized row would
  // rerender on every shell update without this.
  const bag = {
    listeners,
    setNodeRef,
    // A drag gives every row a zero offset when it finds its first target. Null keeps the rows
    // that stay in place from rendering again.
    transform: contextDrag || (transform?.y === 0 && transform.scaleY === 1) ? null : transform,
    transition: contextDrag && isDragging ? "transform 150ms ease-out" : transition,
    isDragging: isDragging && !contextDrag,
  };
  // The sidebar arranges rows from quiet shells, which hold still while a
  // thread streams; reading the live shell here re-renders only this row.
  const liveThread = useThreadShell(
    scopeThreadRef(rowProps.thread.environmentId, rowProps.thread.id),
  );
  // A runtime on the arranged copy but not the run-less live shell is the list's launch overlay.
  const thread =
    liveThread === null
      ? rowProps.thread
      : rowProps.thread.runtime !== null
        ? asLaunchingThread(liveThread)
        : liveThread;
  // Keyed by variant so a card/slim switch remounts the row.
  return <SidebarThreadRow key={rowProps.variant} {...rowProps} thread={thread} sortable={bag} />;
}
export type SidebarSweepAction = "settle" | "unsettle" | "unsnooze";
const dropVerbBadge: Record<SidebarDropVerb, ReactNode> = {
  pin: (
    <>
      <PinIcon aria-hidden className="size-3.5" />
      <T>Pin</T>
    </>
  ),
  unpin: (
    <>
      <PinOffIcon aria-hidden className="size-3.5" />
      <T>Unpin</T>
    </>
  ),
  settle: (
    <>
      <CircleCheckIcon aria-hidden className="size-3.5" />
      <T>Settle</T>
    </>
  ),
  unsettle: (
    <>
      <Undo2Icon aria-hidden className="size-3.5" />
      <T>Un-settle</T>
    </>
  ),
  wake: (
    <>
      <AlarmClockOffIcon aria-hidden className="size-3.5" />
      <T>Wake</T>
    </>
  ),
};

type SidebarThreadRowProps = {
  thread: SidebarThreadSummary;
  variant: SidebarRowVariant;
  /** Outline rows: the group names its model when members use different ones. */
  showsModelName?: boolean | undefined;
  /** The heading of this row's group is being dragged, and the row moves with it. */
  followsGroupDrag?: boolean | undefined;
  /** While this row is dragged: whether the drop puts it in a group. Null when it is not dragged. */
  dragInGroup?: boolean | null | undefined;
  /** For outline rows, only what differs between the members of the group. */
  layout: SidebarRowLayout;
  navigationParent?: string | undefined;
  variantAction: SidebarSweepAction;
  settlementSupported: boolean;
  snoozeSupported: boolean;
  pinningSupported: boolean;
  isPinned: boolean;
  sortable?: SortableThreadRowBag | undefined;
  dropVerb: SidebarDropVerb | null;
  dragOverPinned: boolean;
  sweepAction: SidebarSweepAction | null;
  snoozeWakeLabelText: string | null;
  wokeAt: string | null;
  isActive: boolean;
  // Set on the active row only; scrolls it into view when a reveal is owed.
  revealRef?: ((row: HTMLElement, threadKey: string) => (() => void) | undefined) | undefined;
  // Unlike isActive, never true for the ancestor standing in for an open
  // subagent: drafts and PR clicks care about which composer is on screen.
  isRouteThread: boolean;
  jumpLabel: string | null;
  environmentLabel: string | null;
  environmentMachine: EnvironmentMachineKind;
  project: EnvironmentProject | null;
  /** Projects whose icons the row tries, in order, when its own checkout has none. */
  projectIconFallbacks?: ReadonlyArray<EnvironmentProject> | undefined;
  projectDisplayName: string | null;
  providerEntryByInstanceId: ReadonlyMap<string, SidebarProviderEntry>;
  timestampFormat: TimestampFormat;
  onThreadClick: (event: ReactMouseEvent, threadRef: ScopedThreadRef) => void;
  onThreadActivate: (threadRef: ScopedThreadRef) => void;
  onStartRename: (threadRef: ScopedThreadRef, title: string) => void;
  onRenameTitleChange: (title: string) => void;
  onCommitRename: (threadRef: ScopedThreadRef, title: string) => void;
  onCancelRename: () => void;
  isRenaming: boolean;
  renamingTitle: string;
  onContextMenu: (
    threadRef: ScopedThreadRef,
    position: { x: number; y: number },
    source: ContextMenuSource,
  ) => void;
  onSettle: (threadRef: ScopedThreadRef) => void;
  onActionSweepStart: (
    threadRef: ScopedThreadRef,
    action: SidebarSweepAction,
    event: PointerEvent,
  ) => void;
  onUnsettle: (threadRef: ScopedThreadRef) => void;
  onSnooze: (threadRef: ScopedThreadRef, preset: Pick<SnoozePreset, "snoozedUntil">) => void;
  onUnsnooze: (threadRef: ScopedThreadRef) => void;
  onUnpin: (threadRef: ScopedThreadRef) => void;
  onAcknowledgeWoke: (threadRef: ScopedThreadRef, visitedAt: string) => void;
  onFileDropThreads?: ((threadRef: ScopedThreadRef, files: File[]) => void) | undefined;
  /** A sample row in the layout editor: no live git or pull request lookups, no hover card. */
  preview?: boolean | undefined;
};

// Mounted only while renaming, so each rename starts uncommitted.
function ThreadRenameInput(props: {
  title: string;
  onTitleChange: (title: string) => void;
  onCommit: () => void;
  onCancel: () => void;
}) {
  // Enter and Escape blur the input as it unmounts; that blur must not commit again.
  const settledRef = useRef(false);
  const gt = useGT();
  const handleKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    event.stopPropagation();
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Enter") {
      event.preventDefault();
      settledRef.current = true;
      props.onCommit();
    } else if (event.key === "Escape") {
      event.preventDefault();
      settledRef.current = true;
      props.onCancel();
    }
  };
  return (
    <input
      autoFocus
      value={props.title}
      dir="auto"
      aria-label={gt`Thread title`}
      onChange={(event) => props.onTitleChange(event.target.value)}
      onFocus={(event) => event.currentTarget.select()}
      onKeyDown={handleKeyDown}
      onBlur={() => {
        if (!settledRef.current) props.onCommit();
      }}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      // Bleeds by its own padding, so the text stays where the title was.
      className="-mx-1 min-w-0 flex-1 rounded-sm bg-background px-1 text-sm text-foreground outline-none ring-1 ring-inset ring-ring"
    />
  );
}

const NO_INTENT_PREFETCH = {
  onPointerEnter: undefined,
  onPointerLeave: undefined,
  onPointerDown: undefined,
} as const;

export const SidebarThreadRow = memo(function SidebarThreadRow(props: SidebarThreadRowProps) {
  const gt = useGT();
  const messages = useMessages();
  const {
    isRenaming,
    onCancelRename,
    onCommitRename,
    onContextMenu,
    onAcknowledgeWoke,
    onFileDropThreads,
    onRenameTitleChange,
    onSettle,
    onActionSweepStart,
    onSnooze,
    onStartRename,
    onThreadActivate,
    onThreadClick,
    onUnsettle,
    onUnsnooze,
    onUnpin,
    renamingTitle,
    thread,
    variant,
    variantAction,
  } = props;
  const threadRef = scopeThreadRef(thread.environmentId, thread.id);
  const threadKey = scopedThreadKey(threadRef);
  const canOperateThread = useEnvironmentScope(thread.environmentId, AuthOrchestrationOperateScope);
  const canTriageThread = !useEnvironmentScopeDenied(
    thread.environmentId,
    AuthOrchestrationOperateScope,
  );
  const pendingSync = useAtomValue(
    threadEnvironment.pendingSyncAtom(thread.environmentId),
    (threads) => threads.has(thread.id),
  );
  const { leaseLiveStatus: leased, rowRef: leaseRowRef } = useSidebarRowSubscriptionLease(
    props.isActive,
  );
  // A preview row draws from its thread alone: its sample checkouts and links don't exist.
  const leaseLiveStatus = leased && !props.preview;
  const { revealRef } = props;
  const rowRef = (row: HTMLElement | null) => {
    const stopReveal = row === null ? undefined : revealRef?.(row, threadKey);
    const releaseLease = leaseRowRef(row);
    if (!stopReveal) return releaseLease;
    return () => {
      stopReveal();
      releaseLease?.();
    };
  };
  const isRegeneratingTitle = thread.titleRegeneration != null;
  const localLastVisitedAt = useUiStateStore((state) => state.threadLastVisitedAtById[threadKey]);
  const lastVisitedAt = resolveThreadLastVisitedAt(thread.lastVisitedAt, localLastVisitedAt);
  const isSelected = useThreadSelectionStore((state) => state.selectedThreadKeys.has(threadKey));
  const menuOpen = useRowMenuOpen(threadKey);
  const runningTerminalIds = useThreadRunningTerminalIds({
    environmentId: thread.environmentId,
    threadId: thread.id,
  });
  const hasUnsentDraft = useThreadHasUnsentDraft(props.isRouteThread ? null : threadRef);
  const handleDiscardDraftClick = (event: ReactMouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    discardComposerDraft(threadRef);
  };

  const { checkoutThread, onOtherBranch } = useSidebarCheckout(
    thread,
    props.project,
    leaseLiveStatus,
  );

  const lastVisitedDate = lastVisitedAt === undefined ? null : parseTimestampDate(lastVisitedAt);
  const wokeAtDate = props.wokeAt === null ? null : parseTimestampDate(props.wokeAt);
  const state = resolveThreadState(
    { ...thread, lastVisitedAt },
    {
      woke: wokeAtDate !== null && (lastVisitedDate === null || lastVisitedDate < wokeAtDate),
      snoozed: variantAction === "unsnooze",
    },
  );
  const presentation = THREAD_STATES[state];

  const projectIconFallbacks = props.projectIconFallbacks ?? [];
  const details = (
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
  );

  const threadPrefetch = useThreadIntentPrefetch(threadRef);
  // A preview's sample thread does not exist on the server, so hovering it fetches nothing.
  const intentPrefetch = props.preview ? NO_INTENT_PREFETCH : threadPrefetch;
  const handleClick = (event: ReactMouseEvent) => {
    onThreadClick(event, threadRef);
  };
  const handleAcknowledgeWokeClick = (event: ReactMouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (props.wokeAt === null) return;
    onAcknowledgeWoke(threadRef, props.wokeAt);
  };
  const handleContextMenu = (event: ReactMouseEvent) => {
    event.preventDefault();
    onContextMenu(threadRef, { x: event.clientX, y: event.clientY }, contextMenuSourceOf(event));
  };
  const handleKeyDown = (event: ReactKeyboardEvent) => {
    if (event.target !== event.currentTarget) return;
    if (
      event.key === "F2" &&
      !isRenaming &&
      readEnvironmentScope(threadRef.environmentId, AuthOrchestrationOperateScope)
    ) {
      event.preventDefault();
      onStartRename(threadRef, thread.title);
      return;
    }
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    onThreadActivate(threadRef);
  };
  const handleDoubleClick = (event: ReactMouseEvent) => {
    if (
      !readEnvironmentScope(threadRef.environmentId, AuthOrchestrationOperateScope) ||
      isRenaming ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    if ((event.target as HTMLElement).closest("button, a, input")) return;
    event.preventDefault();
    onStartRename(threadRef, thread.title);
  };
  const [isFileDragOver, setIsFileDragOver] = useState(false);
  const fileDropHandlers = onFileDropThreads
    ? makeWorkspaceFileDropHandlers({
        setDragActive: (active) => setFileDragActive(setIsFileDragOver, active),
        addFiles: (files) => {
          onFileDropThreads(threadRef, files);
        },
        addFolders: () => {},
      })
    : null;
  const handleSettleClick = (event: ReactMouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    onSettle(threadRef);
  };
  const handleActionPointerDown = (event: ReactPointerEvent) => {
    if (!event.isPrimary || event.button !== 0) return;
    event.stopPropagation();
    onActionSweepStart(threadRef, variantAction, event.nativeEvent);
  };
  const handleUnsettleClick = (event: ReactMouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    onUnsettle(threadRef);
  };
  const handleUnsnoozeClick = (event: ReactMouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    onUnsnooze(threadRef);
  };
  const handleUnpinClick = (event: ReactMouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    onUnpin(threadRef);
  };
  const handleSnoozePreset = (preset: Pick<SnoozePreset, "snoozedUntil">) => {
    onSnooze(threadRef, preset);
  };
  const [snoozeMenuOpenRaw, setSnoozeMenuOpen] = useState(false);
  // The React Compiler caches render results on their inputs, so a clock read
  // here would stay frozen until `thread` changes and a queued-turn gate would
  // never reopen. The gate's clock is state, reset with the thread.
  const [snoozeGateClock, setSnoozeGateClock] = useState(() => ({
    thread,
    now: new Date().toISOString(),
  }));
  if (snoozeGateClock.thread !== thread) {
    // oxlint-disable-next-line react/purity -- Reseeds the snooze gate clock only in the render-phase adjustment that runs when the thread changes.
    setSnoozeGateClock({ thread, now: new Date().toISOString() });
  }
  const snoozeGateNow = snoozeGateClock.now;
  const snoozeGateExpiryMs = hasQueuedTurnStart(thread, { now: snoozeGateNow })
    ? Date.parse(thread.latestUserMessageAt ?? "") + QUEUED_TURN_START_GRACE_MS
    : Number.NaN;
  // A gate still closed past its expiry is held by runtime status, not time,
  // so no clock tick can open it.
  const snoozeGateOpensAt =
    Number.isFinite(snoozeGateExpiryMs) && snoozeGateExpiryMs > Date.parse(snoozeGateNow)
      ? snoozeGateExpiryMs + 50
      : null;
  const snoozeGateOpened = useDeadlinePassed(snoozeGateOpensAt);
  if (snoozeGateOpened && snoozeGateOpensAt !== null) {
    setSnoozeGateClock({ thread, now: new Date(snoozeGateOpensAt).toISOString() });
  }
  const showSnoozeButton =
    canTriageThread && props.snoozeSupported && canSnooze(thread, { now: snoozeGateNow });
  // Closing here, not just masking, keeps the menu from reopening when the button returns.
  if (snoozeMenuOpenRaw && !showSnoozeButton) setSnoozeMenuOpen(false);
  const snoozeMenuOpen = snoozeMenuOpenRaw && showSnoozeButton;
  const jumpHintLabel = snoozeMenuOpen ? null : props.jumpLabel;
  const sortable = props.sortable;
  const sortableRootProps = sortable
    ? {
        ref: sortable.setNodeRef,
        style: {
          transform: props.followsGroupDrag
            ? `translate3d(0, var(${SIDEBAR_GROUP_DRAG_OFFSET}, 0px), 0)`
            : CSS.Translate.toString(sortable.transform),
          transition: props.followsGroupDrag ? "none" : sortable.transition,
          // A zero-height boundary also makes dnd-kit scale the source to
          // zero. Only projected peers use scaleY as a visibility sentinel.
          visibility:
            !sortable.isDragging && !props.followsGroupDrag && sortable.transform?.scaleY === 0
              ? ("hidden" as const)
              : undefined,
        },
        ...sortable.listeners,
      }
    : { style: undefined };
  const isDragging = sortable?.isDragging === true;
  const destinationVerb = isDragging
    ? props.dropVerb
    : props.sweepAction === "unsnooze"
      ? "wake"
      : props.sweepAction;
  const destination =
    destinationVerb === null ? null : (
      <span
        role="status"
        className="-my-0.5 ml-auto flex h-5 shrink-0 items-center gap-1 text-xs font-medium text-sidebar-foreground"
      >
        {dropVerbBadge[destinationVerb]}
      </span>
    );

  const accessibility = resolveSidebarRowAccessibility({
    title: thread.title,
    statusLabel: pendingSync ? gt`Pending` : state === "read" ? null : messages(presentation.label),
    projectDisplayName: props.projectDisplayName,
    isActive: props.isActive,
  });

  const lines = sidebarRowLines(variant, props.layout);
  // On one line the title and the state share the width, so the state goes without its words.
  const oneLine = lines.middle.length + lines.bottom.length === 0;
  const keepLines = props.layout.keepLines;
  const titleLine = sidebarRowLineOf(lines, "title") ?? "top";
  const titleWraps = lines[titleLine].some(
    (token) => token.id === "title" && token.form === "wrap",
  );
  // A spacer on the title's line takes the free space, so the title keeps its natural width.
  const titleStretches = !lines[titleLine].some((token) => token.id === "spacer");
  const title = isRenaming ? (
    <ThreadRenameInput
      title={renamingTitle}
      onTitleChange={onRenameTitleChange}
      onCommit={() => onCommitRename(threadRef, renamingTitle)}
      onCancel={onCancelRename}
    />
  ) : (
    <SidebarRowTitle
      title={thread.title}
      emphasized={presentation.emphasized}
      open={props.isActive || isSelected || menuOpen || isDragging}
      regenerating={isRegeneratingTitle}
      wraps={titleWraps}
      className={sidebarRowItemFlexClassName(
        { id: "title", form: null, key: "title" },
        titleStretches,
      )}
    />
  );

  const showPin =
    props.isPinned && (!isDragging || (props.dragOverPinned && props.dropVerb === null));
  const pinIndicator = !showPin ? null : props.pinningSupported &&
    canOperateThread &&
    !isDragging ? (
    <span className="group/unpin -mr-1 flex shrink-0">
      <SharedTooltipTrigger
        render={
          <Button
            size="icon-micro"
            variant="ghost-muted"
            tabIndex={-1}
            aria-label={gt`Unpin thread`}
            onClick={handleUnpinClick}
          />
        }
        label={
          <>
            <T>Unpin thread</T>
          </>
        }
      >
        <PinIcon
          aria-hidden
          className="size-3.5 group-hover/unpin:hidden group-has-[:focus-visible]/unpin:hidden"
        />
        <PinOffIcon
          aria-hidden
          className="hidden size-3.5 group-hover/unpin:block group-has-[:focus-visible]/unpin:block"
        />
      </SharedTooltipTrigger>
    </span>
  ) : (
    <PinIcon aria-label={gt`Pinned`} role="img" className="size-3.5 shrink-0 text-icon-muted" />
  );
  const hostPressureIcon = (
    <SidebarThreadHostPressureIcon environmentId={thread.environmentId} threadId={thread.id} />
  );

  const environmentIcon = (
    <EnvironmentMachineIcon
      aria-hidden
      kind={props.environmentMachine}
      className="size-3.5 shrink-0 text-icon-muted"
    />
  );
  // Components are created here rather than in itemNode, where the compiler cannot cache them:
  // a fresh element would re-render each one whenever the row does.
  const projectFavicon = props.project ? (
    <ProjectFavicon
      project={props.project}
      fallbackProjects={projectIconFallbacks}
      className="size-3.5 shrink-0"
    />
  ) : null;
  const compactEnvironment =
    props.environmentLabel === null ? null : (
      <SharedTooltipTrigger
        render={
          <span
            role="img"
            aria-label={props.environmentLabel}
            className="inline-flex shrink-0 items-center"
          />
        }
        side="top"
        label={props.environmentLabel}
      >
        {environmentIcon}
      </SharedTooltipTrigger>
    );
  // A worktree's own icon names its branch too, so icon only keeps it for worktree threads.
  const compactBranch = checkoutThread.worktreePath?.trim() ? (
    <ThreadWorktreeIndicator thread={checkoutThread} />
  ) : checkoutThread.branch ? (
    <SharedTooltipTrigger
      render={
        <span
          role="img"
          aria-label={checkoutThread.branch}
          className="inline-flex shrink-0 items-center"
        />
      }
      side="top"
      label={checkoutThread.branch}
    >
      <GitBranchIcon aria-hidden className="size-3.5 shrink-0 text-icon-muted" />
    </SharedTooltipTrigger>
  ) : null;
  const worktreeIndicator = <ThreadWorktreeIndicator thread={checkoutThread} />;
  const branchName = checkoutThread.branch ? (
    <MiddleTruncate value={checkoutThread.branch} showTitle={false} />
  ) : null;
  const providerIcon = (
    <SidebarProviderStack
      thread={thread}
      providerEntryByInstanceId={props.providerEntryByInstanceId}
    />
  );
  const terminals = (
    <ThreadTerminalStatusButton
      threadRef={threadRef}
      terminalIds={runningTerminalIds}
      onThreadActivate={onThreadActivate}
    />
  );
  const runningSubagents = thread.runningSubagentCount ?? 0;
  const subagentsLabel = gt`${plural(
    { count: runningSubagents },
    {
      one: part`${n} subagent running`,
      other: part`${n} subagents running`,
    },
  )}`;
  const subagents =
    runningSubagents > 0 ? (
      <SharedTooltipTrigger
        render={
          <span
            role="img"
            aria-label={subagentsLabel}
            className="inline-flex shrink-0 items-center gap-1 text-xs tabular-nums"
          />
        }
        side="top"
        label={subagentsLabel}
      >
        <BotIcon aria-hidden className="size-3.5 shrink-0 text-icon-muted" />
        {runningSubagents}
      </SharedTooltipTrigger>
    ) : null;

  const timeLine = sidebarRowLineOf(lines, "time");
  // A status takes the time's place wherever the layout puts it. With the time hidden it shows at
  // the end of the first line, so it never goes missing.
  const status = pendingSync ? (
    <PendingSyncLabel />
  ) : state === "woke" ? (
    <SharedTooltipTrigger
      holdPositionOnExit
      render={
        <Button
          size="micro"
          variant="ghost-muted"
          tabIndex={-1}
          aria-label={gt`Dismiss Woke notification`}
          onClick={handleAcknowledgeWokeClick}
        />
      }
      label={
        <>
          <T>Dismiss Woke notification</T>
        </>
      }
    >
      <ThreadStateMark state={state} />
      <span role="status">{messages(presentation.label)}</span>
    </SharedTooltipTrigger>
  ) : (
    // Not a live region: a collapsed sidebar is inert, so BackgroundThreadAnnouncer and the open
    // thread's timeline speak status changes instead.
    <ThreadStateSlot
      thread={thread}
      state={
        // The group's heading already says when its threads wake.
        state === "snoozed" && props.snoozeWakeLabelText === null ? "read" : state
      }
      short={oneLine}
      word={state === "snoozed" ? props.snoozeWakeLabelText : null}
      timestamp={
        timeLine === null
          ? null
          : variantAction === "unsettle"
            ? resolveSettledThreadTimestamp(thread)
            : resolveThreadActivityTimestamp(thread)
      }
    />
  );
  const draftPen = hasUnsentDraft ? (
    <SharedTooltipTrigger
      render={
        <span
          role="img"
          aria-label={gt`Unsent draft`}
          data-testid={`sidebar-draft-indicator-${thread.id}`}
          className="inline-flex shrink-0 items-center"
        />
      }
      label={
        <>
          <T>Unsent draft</T>
        </>
      }
    >
      <SquarePenIcon aria-hidden className="size-3.5 text-icon-muted" />
    </SharedTooltipTrigger>
  ) : null;

  const discardControl = hasUnsentDraft ? (
    <SharedTooltipTrigger
      render={
        <Button
          size="icon-micro"
          variant="ghost-muted"
          tabIndex={-1}
          aria-label={gt`Discard draft`}
          onClick={handleDiscardDraftClick}
        />
      }
      label={
        <>
          <T>Discard draft</T>
        </>
      }
    >
      <XIcon className="size-3.5" />
    </SharedTooltipTrigger>
  ) : null;
  const snoozeControl = showSnoozeButton ? (
    <SnoozeMenuButton
      open={snoozeMenuOpen}
      onOpenChange={setSnoozeMenuOpen}
      onSnooze={handleSnoozePreset}
      timestampFormat={props.timestampFormat}
      environmentId={thread.environmentId}
    />
  ) : null;
  const settleControl = props.settlementSupported ? (
    <SharedTooltipTrigger
      side="right"
      render={
        <Button
          size={oneLine ? "icon-micro" : "micro"}
          variant="ghost-muted"
          tabIndex={-1}
          aria-label={gt`Settle thread`}
          onClick={handleSettleClick}
          onPointerDown={handleActionPointerDown}
        />
      }
      label={
        <>
          <T>Settle thread</T>
        </>
      }
    >
      <CheckIcon className="size-3.5" />
      {oneLine ? null : <T>Settle</T>}
    </SharedTooltipTrigger>
  ) : null;
  // A thread that waits on the user keeps saying so under the pointer, where a control that puts it
  // away would invite a slip. Its menu still has them all.
  const controls = presentation.needsYou ? null : variantAction === "unsnooze" ? (
    props.snoozeSupported ? (
      <SharedTooltipTrigger
        side="right"
        render={
          <Button
            size="icon-micro"
            variant="ghost-muted"
            tabIndex={-1}
            aria-label={gt`Wake thread now`}
            onClick={handleUnsnoozeClick}
            onPointerDown={handleActionPointerDown}
          />
        }
        label={
          <>
            <T>Wake thread now</T>
          </>
        }
      >
        <AlarmClockOffIcon className="size-3.5" />
      </SharedTooltipTrigger>
    ) : null
  ) : variantAction === "unsettle" ? (
    props.settlementSupported ? (
      <SharedTooltipTrigger
        side="right"
        render={
          <Button
            size="icon-micro"
            variant="ghost-muted"
            tabIndex={-1}
            aria-label={gt`Un-settle thread`}
            onClick={handleUnsettleClick}
            onPointerDown={handleActionPointerDown}
          />
        }
        label={
          <>
            <T>Un-settle thread</T>
          </>
        }
      >
        <Undo2Icon className="size-3.5" />
      </SharedTooltipTrigger>
    ) : null
  ) : discardControl || snoozeControl || settleControl ? (
    <>
      {discardControl}
      {snoozeControl}
      {settleControl}
    </>
  ) : null;

  const itemNode = (token: SidebarRowToken): ReactNode => {
    switch (token.id) {
      case "projectIcon":
        return projectFavicon;
      case "projectName":
        return props.projectDisplayName ? (
          <span
            className={cn("truncate text-xs", sidebarRowItemFlexClassName(token, titleStretches))}
          >
            {props.projectDisplayName}
          </span>
        ) : null;
      case "environment":
        if (props.environmentLabel === null) return null;
        return token.form === "compact" ? (
          compactEnvironment
        ) : (
          <span
            className={cn(
              "flex items-center gap-1.5 text-xs",
              sidebarRowItemFlexClassName(token, titleStretches),
            )}
          >
            {environmentIcon}
            <span className="min-w-0 truncate">{props.environmentLabel}</span>
          </span>
        );
      case "branch":
        if (!checkoutThread.branch) return null;
        return token.form === "compact" ? (
          compactBranch
        ) : (
          <span
            className={cn(
              "flex items-center gap-1.5 text-xs",
              sidebarRowItemFlexClassName(token, titleStretches),
            )}
          >
            {worktreeIndicator}
            <span className="flex min-w-0">{branchName}</span>
          </span>
        );
      case "terminals":
        return runningTerminalIds.length > 0 ? terminals : null;
      case "subagents":
        return subagents;
      case "agents":
        return (
          <span
            aria-hidden
            className={cn(
              "pointer-events-none inline-flex items-center gap-1",
              props.showsModelName ? "min-w-0" : "shrink-0",
            )}
          >
            {providerIcon}
            {props.showsModelName ? (
              <span className="truncate text-xs">
                {resolveSidebarThreadModel(thread, props.providerEntryByInstanceId).label}
              </span>
            ) : null}
          </span>
        );
      case "spacer":
        return <span className={sidebarRowItemFlexClassName(token, titleStretches)} />;
      case "time":
        return (
          // Inline, the status shrinks last rather than spilling.
          <span className="flex min-w-0 shrink-[0.01] items-center gap-1.5 overflow-hidden text-xs">
            {draftPen}
            {status}
          </span>
        );
      case "title":
        return (
          <>
            {title}
            {isRegeneratingTitle ? (
              <span role="status" className="sr-only">
                <T>Regenerating title</T>
              </span>
            ) : null}
          </>
        );
    }
  };
  // Each item is built once per render, though line folding asks for it before the line draws it.
  const builtNodes = new Map<string, ReactNode>();
  const nodeFor = (token: SidebarRowToken) => {
    if (!builtNodes.has(token.key)) builtNodes.set(token.key, itemNode(token));
    return builtNodes.get(token.key) ?? null;
  };
  const resolvedLines = resolveSidebarRowLines({
    lines,
    titleLine,
    keepLines,
    hasContent: (token) => nodeFor(token) !== null,
  });
  const visibleLines = SIDEBAR_ROW_VISIBLE_LINES.filter((line) => resolvedLines[line] !== null);
  // A time that ends its line is the row's status slot, where hover swaps it for the controls.
  // Read from the layout: agents folded in from another line join after it.
  const timeIsSlot = timeLine !== null && lines[timeLine].at(-1)?.id === "time";
  const slotLine = timeIsSlot ? timeLine : visibleLines[0]!;
  // The controls narrow a title on their own line and would rewrap it, so that line keeps both
  // rows. So does a card of fixed height. Otherwise only a title that needs a second row takes it.
  const titleReserves = titleWraps && (slotLine === titleLine || keepLines.length > 0);
  const titleGrows = titleWraps && !titleReserves;
  const box = sidebarRowBox({
    titleLines: titleReserves ? 2 : 1,
    otherLines: visibleLines.length - 1,
    grows: titleGrows,
  });
  const renderLine = (line: SidebarRowVisibleLine, index: number) => {
    const holdsTitle = line === titleLine;
    return (
      <div
        key={line}
        className={cn(
          "flex min-w-0 gap-1.5 text-secondary-label",
          index > 0 && "mt-0.5",
          !holdsTitle
            ? "h-4 items-center"
            : titleReserves
              ? "h-10 items-start"
              : titleGrows
                ? "min-h-5 items-start"
                : "h-5 items-center",
        )}
      >
        {/* Clipped, so a crowded line cannot push the slot out of the row. The bleed keeps the
            rename field's frame and an icon's badge inside the clip. */}
        <div
          className={cn(
            "-mx-1 flex min-w-0 flex-1 gap-1.5 overflow-x-clip px-1",
            holdsTitle && titleWraps ? "items-start" : "items-center",
          )}
        >
          {(resolvedLines[line] ?? []).map((token) => {
            if (timeIsSlot && token.id === "time") return null;
            const node = nodeFor(token);
            return node === null ? null : <Fragment key={token.key}>{node}</Fragment>;
          })}
          {holdsTitle ? (
            <>
              {hostPressureIcon}
              {pinIndicator}
            </>
          ) : null}
        </div>
        {line !== slotLine ? null : isDragging || props.sweepAction !== null ? (
          destination
        ) : (
          <SidebarRowSlot
            status={
              timeIsSlot || timeLine === null ? (
                <>
                  {draftPen}
                  {status}
                </>
              ) : null
            }
            controls={controls}
            keepsStatus={state === "woke" && !pendingSync}
            controlsHeld={snoozeMenuOpen}
            jumpLabel={jumpHintLabel}
          />
        )}
      </div>
    );
  };
  const indented =
    variant === "folder" ||
    variant === "folder-multiline" ||
    // A dragged row sits at the depth the drop gives it.
    (props.dragInGroup ?? variant === "outline");

  return (
    <li
      data-thread-item={threadKey}
      {...sortableRootProps}
      {...(fileDropHandlers ?? {})}
      className={cn(
        box.itemClassName,
        "[content-visibility:auto]",
        isDragging && "relative z-20",
        props.followsGroupDrag && "relative z-20 bg-sidebar",
      )}
      style={{ ...sortableRootProps.style, ...box.itemStyle }}
    >
      <ThreadHoverCardTrigger
        card={details}
        disabled={isRenaming || snoozeMenuOpen || isDragging || props.preview}
        render={
          <div
            ref={rowRef}
            role="button"
            tabIndex={-1}
            data-sidebar-row={threadKey}
            data-sidebar-parent={props.navigationParent}
            aria-label={accessibility.label}
            aria-current={accessibility.current}
            data-testid={`sidebar-row-${variant === "folder-multiline" ? "folder" : variant}`}
            aria-busy={isRegeneratingTitle || undefined}
            className={cn(
              sidebarRowSurfaceClassName({
                filled:
                  props.isActive ||
                  isSelected ||
                  menuOpen ||
                  props.sweepAction !== null ||
                  isFileDragOver,
                lifted: isDragging,
              }),
              isFileDragOver && "ring-2 ring-inset ring-ring",
            )}
            onClick={handleClick}
            onPointerEnter={intentPrefetch.onPointerEnter}
            onPointerLeave={intentPrefetch.onPointerLeave}
            onPointerDown={intentPrefetch.onPointerDown}
            onDoubleClick={handleDoubleClick}
            onKeyDown={handleKeyDown}
            onContextMenu={handleContextMenu}
          />
        }
      >
        <div
          // Under a heading, titles line up with the heading's name.
          className={cn(box.contentClassName, indented && "ps-8")}
          style={box.contentStyle}
        >
          {visibleLines.map(renderLine)}
        </div>
      </ThreadHoverCardTrigger>
    </li>
  );
});
