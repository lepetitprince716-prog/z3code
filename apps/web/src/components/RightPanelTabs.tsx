import { msg, T, useGT, useMessages } from "gt-react";
import { contextMenuSourceOf } from "../contextMenuSource";
import { m, type MessageResolver } from "../i18n/messages";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  threadRuntimeIsActive,
  type EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import { useQuietThreadShell } from "~/state/entities";
import type {
  ContextMenuItem,
  EnvironmentId,
  ResolvedKeybindingsConfig,
  ThreadId,
} from "@t3tools/contracts";
import { getTerminalLabel } from "@t3tools/shared/terminalLabelsCopy";
import { formatSubagentDisplayTitle } from "@t3tools/client-runtime/state/subagent-display";
import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { restrictToFirstScrollableAncestor, restrictToHorizontalAxis } from "@dnd-kit/modifiers";
import {
  horizontalListSortingStrategy,
  SortableContext,
  type SortingStrategy,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  ArrowLeft,
  Bot,
  ChevronLeft,
  ChevronRight,
  FileText,
  type LucideIcon,
  MessagesSquare,
  Plus,
  TerminalSquare,
} from "lucide-react";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type Ref,
  type RefObject,
  useEffect,
  useEffectEvent,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { isPreviewFileSurface, type RightPanelSurface } from "~/rightPanelStore";
import { openCommandPalette } from "~/commandPaletteBus";
import { cn } from "~/lib/utils";
import { resolveShortcutCommand, type ShortcutMatchContext } from "~/keybindings";
import { readLocalApi } from "~/localApi";
import { useStableCallback } from "~/hooks/useStableCallback";
import { Button } from "~/components/ui/button";
import { Kbd } from "~/components/ui/kbd";
import { Menu, MenuItem, MenuPopup, MenuShortcut, MenuTrigger } from "~/components/ui/menu";
import { ScrollArea } from "~/components/ui/scroll-area";
import { PanelTabCloseButton, panelTabClassName } from "~/components/ui/panel-tab-close-button";
import { useTheme } from "~/hooks/useTheme";
import type { PreviewPanelInlineSize } from "~/hooks/usePreviewPanelInlineSize";
import { COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS } from "~/workspaceTitlebar";

import { PreviewPanelShell, type PreviewPanelMode } from "./preview/PreviewPanelShell";
import { PierreEntryIcon } from "./chat/PierreEntryIcon";
import { observeResize } from "~/lib/observeResize";
import { surfaceShortcutKey } from "~/lib/surfaceShortcutKey";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";

export interface RightPanelTabsHandle {
  closeSelectedTabs: () => boolean;
}

export interface RightPanelTabsProps {
  ref?: Ref<RightPanelTabsHandle>;
  mode: PreviewPanelMode;
  maximized?: boolean;
  open?: boolean;
  restoreFocusOnUnmount?: (origin: HTMLElement | null) => HTMLElement | null;
  keybindings: ResolvedKeybindingsConfig;
  getShortcutContext: () => ShortcutMatchContext;
  widthStorageKey?: string;
  inlineSize?: PreviewPanelInlineSize;
  /** Returns to the conversation; set where the panel covers it. */
  onBack?: (() => void) | undefined;
  selectionScope?: string | null;
  surfaces: readonly RightPanelSurface[];
  environmentId: EnvironmentId | null;
  activeSurfaceId: string | null;
  terminalLabelsById: ReadonlyMap<string, string>;
  onActivate: (surface: RightPanelSurface) => void;
  onKeepFile?: (relativePath: string) => void;
  onCloseSurface: (surface: RightPanelSurface) => void;
  onCloseSelectedSurfaces: (surfaces: readonly RightPanelSurface[]) => void;
  /** Moves a subagent or side chat tab to the main screen. */
  onOpenInMainView?: (surface: Extract<RightPanelSurface, { kind: "thread" }>) => void;
  onCloseOtherSurfaces: (surface: RightPanelSurface) => void;
  onCloseSurfacesToRight: (surface: RightPanelSurface) => void;
  onCloseAllSurfaces: () => void;
  onMoveSurfaces?: (surfaceIds: readonly string[], targetId: string) => void;
  onCopyFilePath: (relativePath: string) => void;
  onAddTerminal: () => void;
  /** Absent where subagents are not offered (e.g. non-thread pages). */
  onAddSubagents?: (() => void) | undefined;
  /** Absent where side chats are not offered. */
  onAddSideChat?: (() => void) | undefined;
  filesAvailable?: boolean;
  terminalAvailable: boolean;
  subagentsAvailable?: boolean;
  subagentsStatus?: "approval" | "user_input" | "running" | null | undefined;
  sideChatAvailable?: boolean;
  children: ReactNode;
}

// Closed keepMounted popups must stop blocking shortcuts once their exit transition ends.
const LAUNCHER_SHORTCUT_BLOCKING_LAYERS = [
  "dialog-popup",
  "alert-dialog-popup",
  "command-dialog-popup",
  "menu-popup",
  "select-popup",
  "popover-popup",
  "combobox-popup",
  "autocomplete-popup",
]
  .map((slot) => `[data-slot="${slot}"]:is([data-open],[data-ending-style])`)
  .concat('[data-context-menu="true"]')
  .join(",");

type TabContextMenuAction =
  | "open-in-main-view"
  | "keep-open"
  | "copy-path"
  | "close"
  | "close-selected"
  | "close-others"
  | "close-to-right"
  | "close-all";

const TAB_SCROLL_EDGE_TOLERANCE = 1;
// Tabs move by pointer only, so the keyboard instructions dnd-kit announces would be wrong here.
const TAB_DRAG_ACCESSIBILITY = {
  screenReaderInstructions: { draggable: "" },
  announcements: {
    onDragStart: () => undefined,
    onDragOver: () => undefined,
    onDragEnd: () => undefined,
    onDragCancel: () => undefined,
  },
};
const TAB_DRAG_MODIFIERS = [restrictToHorizontalAxis, restrictToFirstScrollableAncestor];

function tabScrollViewport(root: HTMLDivElement | null): HTMLDivElement | null {
  return root?.querySelector<HTMLDivElement>('[data-slot="scroll-area-viewport"]') ?? null;
}

type SurfaceShortcutEvent = Pick<
  KeyboardEvent,
  "altKey" | "ctrlKey" | "defaultPrevented" | "isComposing" | "key" | "metaKey"
> &
  Partial<Pick<KeyboardEvent, "code" | "getModifierState">>;

export function surfaceShortcutActionForKey<const Action extends { shortcut: string }>(
  actions: readonly Action[],
  event: SurfaceShortcutEvent,
): Action | null {
  if (event.defaultPrevented || event.isComposing) return null;
  if (event.metaKey || event.ctrlKey || event.altKey) return null;
  const key = surfaceShortcutKey(event);
  return actions.find((action) => action.shortcut.toLowerCase() === key) ?? null;
}

/** Skip contenteditable=false islands to find their editable host, matching the composer typing guard. */
function surfaceShortcutTargetsTypingContext(
  target: { closest(selectors: string): unknown } | null,
): boolean {
  return (
    target?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])') !=
    null
  );
}

interface SurfaceAction {
  readonly label: string;
  readonly description: string;
  readonly icon: LucideIcon;
  readonly shortcut: string;
  readonly onClick: () => void;
}

/** What the start page and the add menu offer. A panel that cannot open now is not listed. */
function useSurfaceActions(
  props: Pick<
    RightPanelTabsProps,
    | "filesAvailable"
    | "terminalAvailable"
    | "subagentsAvailable"
    | "sideChatAvailable"
    | "onAddTerminal"
    | "onAddSubagents"
    | "onAddSideChat"
  >,
): readonly SurfaceAction[] {
  const gt = useGT();
  const actions: SurfaceAction[] = [];
  if (props.filesAvailable) {
    actions.push({
      label: gt`Files`,
      description: gt`Find and read a file in this project.`,
      icon: FileText,
      shortcut: "F",
      onClick: () => openCommandPalette({ open: "files" }),
    });
  }
  if (props.terminalAvailable) {
    actions.push({
      label: gt`Terminal`,
      description: gt`Run commands in this project's folder.`,
      icon: TerminalSquare,
      shortcut: "T",
      onClick: props.onAddTerminal,
    });
  }
  if (props.subagentsAvailable && props.onAddSubagents) {
    actions.push({
      label: gt`Subagents`,
      description: gt`Watch and open subagents running for this thread.`,
      icon: Bot,
      shortcut: "A",
      onClick: props.onAddSubagents,
    });
  }
  if (props.sideChatAvailable && props.onAddSideChat) {
    actions.push({
      label: gt`Side chat`,
      description: gt`Ask a side question while this thread keeps working.`,
      icon: MessagesSquare,
      shortcut: "S",
      onClick: props.onAddSideChat,
    });
  }
  return actions;
}

function RightPanelStartPage(props: { open: boolean; actions: readonly SurfaceAction[] }) {
  const gt = useGT();
  const { actions } = props;

  const handleShortcut = useEffectEvent((event: KeyboardEvent) => {
    if (!props.open) return;
    const action = surfaceShortcutActionForKey(actions, event);
    if (!action) return;
    if (document.querySelector(LAUNCHER_SHORTCUT_BLOCKING_LAYERS)) return;
    const target = event.composedPath()[0] ?? event.target;
    if (target instanceof Element && surfaceShortcutTargetsTypingContext(target)) return;
    event.preventDefault();
    event.stopPropagation();
    action.onClick();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes a capture-phase window keydown listener for surface shortcuts while the menu is mounted
  useEffect(() => {
    const handler = (event: KeyboardEvent) => handleShortcut(event);
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, []);

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    const rows = [...event.currentTarget.querySelectorAll("button")];
    if (step === 0 || rows.length === 0) return;
    event.preventDefault();
    const current = rows.findIndex((row) => row === document.activeElement);
    const next = current === -1 && step === -1 ? rows.length - 1 : current + step;
    rows[(next + rows.length) % rows.length]?.focus();
  };

  return (
    <div
      data-workspace-focus-default
      tabIndex={-1}
      onKeyDown={handleKeyDown}
      aria-label={gt`Open a panel`}
      role="group"
      data-surface-launcher-keys={
        props.open ? actions.map((action) => action.shortcut).join("") : undefined
      }
      className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-2 outline-none"
    >
      {actions.length === 0 ? (
        <p className="px-2 py-1.5 text-sm text-muted-foreground">
          <T>Open a project to use this panel.</T>
        </p>
      ) : null}
      {actions.map((action) => (
        <SurfaceActionRow key={action.shortcut} action={action} />
      ))}
    </div>
  );
}

function SurfaceActionRow({ action }: { action: SurfaceAction }) {
  const descriptionId = useId();
  const Icon = action.icon;
  return (
    <button
      type="button"
      onClick={action.onClick}
      aria-describedby={descriptionId}
      className="flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-left outline-none transition-colors duration-120 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset pointer-coarse:min-h-13"
    >
      <Icon className="size-4 shrink-0 text-icon-muted" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm text-foreground">{action.label}</span>
        <span id={descriptionId} aria-hidden className="truncate text-xs text-muted-foreground">
          {action.description}
        </span>
      </span>
      <Kbd className="pointer-coarse:hidden">{action.shortcut}</Kbd>
    </button>
  );
}

function surfaceTitle(
  surface: RightPanelSurface,
  terminalLabelsById: ReadonlyMap<string, string>,
  resolve: MessageResolver = m,
): string {
  switch (surface.kind) {
    case "file":
      return surface.relativePath.slice(
        Math.max(surface.relativePath.lastIndexOf("/"), surface.relativePath.lastIndexOf("\\")) + 1,
      );
    case "terminal":
      return (
        terminalLabelsById.get(surface.activeTerminalId) ??
        getTerminalLabel(surface.activeTerminalId, resolve)
      );
    case "subagents":
      return resolve(msg("Subagents"));
    case "thread":
      // Until the thread's own title loads.
      return resolve(msg("Thread"));
  }
}

function SurfaceIcon({
  surface,
  theme,
  environmentId,
  subagentsStatus,
}: {
  surface: RightPanelSurface;
  theme: "light" | "dark";
  environmentId: EnvironmentId | null;
  subagentsStatus?: "approval" | "user_input" | "running" | null | undefined;
}) {
  switch (surface.kind) {
    case "file":
      return (
        <PierreEntryIcon
          pathValue={surface.relativePath}
          kind="file"
          theme={theme}
          className="size-3"
        />
      );
    case "terminal":
      return <TerminalSquare className="size-3 shrink-0" />;
    case "subagents":
      return (
        <>
          <Bot className="size-3 shrink-0" />
          {subagentsStatus ? (
            <span
              className={cn(
                "absolute -top-0.5 -right-0.5 size-1.5 rounded-full",
                subagentsStatus === "running" ? "bg-running" : "bg-attention",
              )}
              aria-hidden
            />
          ) : null}
        </>
      );
    case "thread":
      return <SideChatTabIcon environmentId={environmentId} threadId={surface.threadId} />;
  }
}

const SIDE_CHAT_STATE_LABELS = {
  "needs approval": msg("needs approval"),
  "needs input": msg("needs input"),
  running: msg({ context: "side chat status" })`running`,
} as const;

/** What a side chat tab's dot shows and its title's accessible name says. */
function sideChatTabState(shell: EnvironmentThreadShell | null) {
  if (shell === null) return null;
  if (shell.hasPendingApprovals || shell.pendingSubagentRequest === "approval") {
    return "needs approval";
  }
  if (shell.hasPendingUserInput || shell.pendingSubagentRequest === "user_input") {
    return "needs input";
  }
  return threadRuntimeIsActive(shell.runtime) ? "running" : null;
}

// Static dots: a side chat or subagent tab can stay open for a whole run.
function SideChatTabIcon(props: { environmentId: EnvironmentId | null; threadId: ThreadId }) {
  const shell = useQuietThreadShell(
    props.environmentId === null ? null : scopeThreadRef(props.environmentId, props.threadId),
  );
  const state = sideChatTabState(shell);
  const Icon = shell !== null && shell.lineage.sideChat !== true ? Bot : MessagesSquare;
  return (
    <>
      <Icon className="size-3 shrink-0" />
      {state === null ? null : (
        <span
          className={cn(
            "absolute -top-0.5 -right-0.5 size-1.5 rounded-full",
            state === "running" ? "bg-running" : "bg-attention",
          )}
          aria-hidden
        />
      )}
    </>
  );
}

function tabSortingStrategy(selectionStart: number, selectionLength: number): SortingStrategy {
  if (selectionLength < 2) return horizontalListSortingStrategy;
  const selectionEnd = selectionStart + selectionLength - 1;
  return (input) => {
    const { activeIndex, overIndex, index, rects } = input;
    if (activeIndex < selectionStart || activeIndex > selectionEnd) {
      return horizontalListSortingStrategy(input);
    }
    const first = rects[selectionStart];
    const last = rects[selectionEnd];
    const second = rects[selectionStart + 1];
    if (!first || !last || !second) return null;
    const stride = last.right - first.left + (second.left - first.right);
    if (index > selectionEnd && index <= overIndex) {
      return { x: -stride, y: 0, scaleX: 1, scaleY: 1 };
    }
    if (index < selectionStart && index >= overIndex) {
      return { x: stride, y: 0, scaleX: 1, scaleY: 1 };
    }
    return null;
  };
}

function SortableTabList(props: {
  surfaces: readonly RightPanelSurface[];
  selectedIds: readonly string[];
  onClearSelection: () => void;
  onMove: RightPanelTabsProps["onMoveSurfaces"];
  children: ReactNode;
}) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const mounted = useRef(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the document-level pointer sensor can finish after this list unmounts
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const surfaceIds = props.surfaces.map((surface) => surface.id);
  const { onMove, selectedIds } = props;
  const strategy = tabSortingStrategy(
    surfaceIds.findIndex((id) => id === selectedIds[0]),
    selectedIds.length,
  );
  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (!mounted.current || !over) return;
    const activeId = String(active.id);
    const targetId = String(over.id);
    const movingIds = selectedIds.includes(activeId) ? selectedIds : [activeId];
    if (!movingIds.includes(targetId)) onMove?.(movingIds, targetId);
  };
  return (
    <DndContext
      sensors={sensors}
      accessibility={TAB_DRAG_ACCESSIBILITY}
      collisionDetection={closestCenter}
      modifiers={TAB_DRAG_MODIFIERS}
      onDragStart={({ active }) => {
        if (mounted.current && !selectedIds.includes(String(active.id))) props.onClearSelection();
      }}
      onDragEnd={handleDragEnd}
    >
      <SortableContext items={surfaceIds} strategy={strategy}>
        {props.children}
      </SortableContext>
    </DndContext>
  );
}

interface RightPanelTabHandlers {
  onKeepFile: (relativePath: string) => void;
  onActivate: (surface: RightPanelSurface, extendSelection: boolean) => void;
  onClose: (surface: RightPanelSurface) => void;
  onAuxClick: (event: ReactMouseEvent, surface: RightPanelSurface) => void;
  onContextMenu: (event: ReactMouseEvent, surface: RightPanelSurface) => void;
}

// Chromium on Linux only suppresses primary-selection paste when mouseup is cancelled.
function preventTabMiddleButtonDefault(event: ReactMouseEvent) {
  if (event.button !== 1) return;
  event.preventDefault();
}

// Stable handlers and per-tab values let the compiler reuse tabs across parent renders.
function RightPanelTab(
  props: RightPanelTabHandlers & {
    surface: RightPanelSurface;
    dragDisabled: boolean;
    active: boolean;
    selected: boolean;
    tabListRef: RefObject<HTMLDivElement | null>;
    title: string;
    theme: "light" | "dark";
    environmentId: EnvironmentId | null;
    subagentsStatus?: "approval" | "user_input" | "running" | null | undefined;
  },
) {
  const gt = useGT();
  const messages = useMessages();
  const { surface, onActivate, onKeepFile, onClose, onAuxClick, onContextMenu } = props;
  const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: surface.id,
    disabled: props.dragDisabled,
  });
  const translation = CSS.Translate.toString(transform);
  const { tabListRef } = props;
  const groupTranslation = props.selected && isDragging ? translation : undefined;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- shares the applied drag transform with selected peers before paint, including during autoscroll
  useLayoutEffect(() => {
    if (groupTranslation === undefined) return;
    const strip = tabListRef.current;
    if (!strip) return;
    strip.setAttribute("data-dragging-selection", "");
    strip.style.setProperty("--selected-tab-drag-transform", groupTranslation);
    return () => {
      strip.removeAttribute("data-dragging-selection");
      strip.style.removeProperty("--selected-tab-drag-transform");
    };
  }, [groupTranslation, tabListRef]);
  const sideChatShell = useQuietThreadShell(
    surface.kind === "thread" && props.environmentId !== null
      ? scopeThreadRef(props.environmentId, surface.threadId)
      : null,
  );
  const title =
    sideChatShell === null
      ? props.title
      : sideChatShell.lineage.sideChat === true
        ? // A side chat is saved under this title until its first message names it.
          sideChatShell.title === "Side chat"
          ? gt`Side chat`
          : sideChatShell.title
        : formatSubagentDisplayTitle(sideChatShell.title);
  const sideChatState = sideChatTabState(sideChatShell);
  const subagentsTabState =
    surface.kind !== "subagents" ||
    props.subagentsStatus === null ||
    props.subagentsStatus === undefined
      ? null
      : props.subagentsStatus === "approval"
        ? "needs approval"
        : props.subagentsStatus === "user_input"
          ? "needs input"
          : "running";
  const tabActivityState = sideChatState ?? subagentsTabState;
  const content = (
    <>
      <PanelTabCloseButton label={gt`Close ${{ title }}`} onClick={() => onClose(surface)}>
        <SurfaceIcon
          surface={surface}
          theme={props.theme}
          environmentId={props.environmentId}
          subagentsStatus={props.subagentsStatus}
        />
      </PanelTabCloseButton>
      <SharedTooltipTrigger
        render={
          <button
            type="button"
            onDoubleClick={(event) => {
              if (!event.shiftKey && isPreviewFileSurface(surface)) {
                onKeepFile(surface.relativePath);
              }
            }}
            className="cursor-pointer flex min-w-0 items-center before:absolute before:inset-0 before:-z-10 before:rounded-md"
            aria-pressed={props.active || props.selected}
            aria-label={
              tabActivityState === null
                ? undefined
                : gt`${{ title }}, ${{ state: messages(SIDE_CHAT_STATE_LABELS[tabActivityState]) }}`
            }
            onClick={(event) => onActivate(surface, event.shiftKey)}
          >
            <span
              className={cn("truncate", isPreviewFileSurface(surface) && "text-muted-foreground")}
            >
              {title}
            </span>
          </button>
        }
        label={title}
      />
    </>
  );
  return (
    <div
      data-active-tab={props.active}
      data-selected-tab={props.selected || undefined}
      onClick={(event) => {
        if (event.target === event.currentTarget) onActivate(surface, event.shiftKey);
      }}
      onMouseDown={preventTabMiddleButtonDefault}
      onMouseUp={preventTabMiddleButtonDefault}
      onAuxClick={(event) => onAuxClick(event, surface)}
      onContextMenu={(event) => onContextMenu(event, surface)}
      {...listeners}
      ref={setNodeRef}
      style={{ transform: translation, transition }}
      className={cn(
        panelTabClassName(props.active),
        "relative isolate",
        props.selected &&
          "bg-primary/15 text-foreground ring-1 ring-inset ring-primary/50 hover:bg-primary/20",
        props.selected &&
          !isDragging &&
          "in-data-dragging-selection:relative in-data-dragging-selection:z-10 in-data-dragging-selection:transform-(--selected-tab-drag-transform)! in-data-dragging-selection:transition-none!",
        isDragging && "relative z-10",
      )}
    >
      {content}
    </div>
  );
}

export function RightPanelTabs({ ref, ...props }: RightPanelTabsProps) {
  const gt = useGT();
  const messages = useMessages();
  const focusedSurface = props.surfaces.find((surface) => surface.id === props.activeSurfaceId);
  const { resolvedTheme } = useTheme();
  const tabListRef = useRef<HTMLDivElement>(null);
  const addSurfaceTriggerRef = useRef<HTMLButtonElement>(null);
  const [selection, setSelection] = useState<{
    scope: RightPanelTabsProps["selectionScope"];
    anchorId: string;
    endId: string;
  } | null>(null);
  const [addSurfaceMenuOpen, setAddSurfaceMenuOpen] = useState(false);
  const [tabScrollState, setTabScrollState] = useState({
    hasOverflow: false,
    canScrollLeft: false,
    canScrollRight: false,
  });
  const anchorIndex = selection
    ? props.surfaces.findIndex((surface) => surface.id === selection.anchorId)
    : -1;
  const endIndex = selection
    ? props.surfaces.findIndex((surface) => surface.id === selection.endId)
    : -1;
  const hasSelection =
    selection !== null &&
    props.open !== false &&
    selection.scope === props.selectionScope &&
    selection.anchorId === props.activeSurfaceId &&
    anchorIndex >= 0 &&
    endIndex >= 0;
  if (selection !== null && !hasSelection) setSelection(null);
  const selectedSurfaces = hasSelection
    ? props.surfaces.slice(Math.min(anchorIndex, endIndex), Math.max(anchorIndex, endIndex) + 1)
    : [];
  const selectedIds = selectedSurfaces.map((surface) => surface.id);
  const clearSelection = useStableCallback(() => setSelection(null));
  useImperativeHandle(ref, () => ({
    closeSelectedTabs: () => {
      if (!hasSelection) return false;
      props.onCloseSelectedSurfaces(selectedSurfaces);
      return true;
    },
  }));

  const updateTabScrollState = (viewport: HTMLDivElement, availableWidth: number) => {
    // The arrows take up space in the strip only while the tabs overflow.
    const hasOverflow = viewport.scrollWidth - availableWidth > TAB_SCROLL_EDGE_TOLERANCE;
    const canScrollLeft = hasOverflow && viewport.scrollLeft > TAB_SCROLL_EDGE_TOLERANCE;
    const canScrollRight =
      hasOverflow &&
      viewport.scrollLeft + viewport.clientWidth < viewport.scrollWidth - TAB_SCROLL_EDGE_TOLERANCE;
    setTabScrollState((current) => {
      if (
        current.hasOverflow === hasOverflow &&
        current.canScrollLeft === canScrollLeft &&
        current.canScrollRight === canScrollRight
      ) {
        return current;
      }
      return { hasOverflow, canScrollLeft, canScrollRight };
    });
  };

  const scrollTabs = (direction: -1 | 1) => {
    const viewport = tabScrollViewport(tabListRef.current);
    if (!viewport) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    viewport.scrollBy({
      left: direction * Math.max(120, viewport.clientWidth * 0.75),
      behavior: reduceMotion ? "auto" : "smooth",
    });
  };

  const addSurfaceActions = useSurfaceActions(props);
  const canAddSurface = addSurfaceActions.length > 0;

  if ((props.open === false || !canAddSurface) && addSurfaceMenuOpen) setAddSurfaceMenuOpen(false);

  const addSurfaceMenuBlocked = () =>
    !addSurfaceMenuOpen && document.querySelector(LAUNCHER_SHORTCUT_BLOCKING_LAYERS) !== null;
  const onNewSurfaceKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing) return;
    if (
      resolveShortcutCommand(event, props.keybindings, {
        matchCommand: (candidate) => candidate === "rightPanel.new",
        readContext: () => ({ ...props.getShortcutContext(), rightPanelOpen: true }),
      }) !== "rightPanel.new"
    )
      return;
    if (addSurfaceMenuBlocked()) return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat && !addSurfaceMenuOpen) {
      addSurfaceTriggerRef.current?.focus();
      setAddSurfaceMenuOpen(true);
    }
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes document keydown for the new surface shortcut while the panel is open and can add a surface
  useEffect(() => {
    if (props.open === false || !canAddSurface) return;
    document.addEventListener("keydown", onNewSurfaceKeyDown, true);
    return () => {
      document.removeEventListener("keydown", onNewSurfaceKeyDown, true);
    };
  }, [props.open, canAddSurface]);

  const handleAddSurfaceMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const action = surfaceShortcutActionForKey(addSurfaceActions, event.nativeEvent);
    if (!action) return;
    event.preventDefault();
    event.stopPropagation();
    setAddSurfaceMenuOpen(false);
    action.onClick();
  };

  const handleTabContextMenu = async (event: ReactMouseEvent, surface: RightPanelSurface) => {
    event.preventDefault();
    event.stopPropagation();

    const api = readLocalApi();
    if (!api) return;

    const surfaceIndex = props.surfaces.findIndex((entry) => entry.id === surface.id);
    if (surfaceIndex < 0) return;

    const items: ContextMenuItem<TabContextMenuAction>[] = [];
    if (surface.kind === "thread" && props.onOpenInMainView) {
      items.push({ id: "open-in-main-view", label: gt`Open in main view` });
    }
    if (isPreviewFileSurface(surface) && props.onKeepFile) {
      items.push({ id: "keep-open", label: gt`Keep open` });
    }
    if (surface.kind === "file" && surface.attachment === undefined) {
      items.push({ id: "copy-path", label: gt`Copy path` });
    }
    items.push(
      selectedIds.includes(surface.id)
        ? { id: "close-selected", label: gt`Close selected tabs` }
        : { id: "close", label: gt`Close` },
      {
        id: "close-others",
        label: gt`Close others`,
        disabled: props.surfaces.length <= 1,
      },
      {
        id: "close-to-right",
        label: gt`Close to the right`,
        disabled: surfaceIndex >= props.surfaces.length - 1,
      },
      {
        id: "close-all",
        label: gt`Close all`,
        disabled: props.surfaces.length === 0,
      },
    );

    const action = await api.contextMenu.show(
      items,
      { x: event.clientX, y: event.clientY },
      contextMenuSourceOf(event),
    );
    switch (action) {
      case "open-in-main-view":
        if (surface.kind === "thread") {
          props.onOpenInMainView?.(surface);
        }
        break;
      case "keep-open":
        if (isPreviewFileSurface(surface)) {
          props.onKeepFile?.(surface.relativePath);
        }
        break;
      case "copy-path":
        if (surface.kind === "file" && surface.attachment === undefined) {
          props.onCopyFilePath(surface.relativePath);
        }
        break;
      case "close":
        props.onCloseSurface(surface);
        break;
      case "close-selected":
        props.onCloseSelectedSurfaces(selectedSurfaces);
        break;
      case "close-others":
        props.onCloseOtherSurfaces(surface);
        break;
      case "close-to-right":
        props.onCloseSurfacesToRight(surface);
        break;
      case "close-all":
        props.onCloseAllSurfaces();
        break;
      case null:
        break;
    }
  };
  const handleTabAuxClick = (event: ReactMouseEvent, surface: RightPanelSurface) => {
    if (event.button !== 1) return;
    event.preventDefault();
    event.stopPropagation();
    props.onCloseSurface(surface);
  };
  const onActivateTab = useStableCallback(
    (surface: RightPanelSurface, extendSelection: boolean) => {
      if (extendSelection && focusedSurface) {
        setSelection(
          surface.id === focusedSurface.id
            ? null
            : { scope: props.selectionScope, anchorId: focusedSurface.id, endId: surface.id },
        );
        return;
      }
      setSelection(null);
      props.onActivate(surface);
    },
  );
  const onCloseTab = useStableCallback(props.onCloseSurface);
  const onKeepFileTab = useStableCallback((relativePath: string) => {
    props.onKeepFile?.(relativePath);
  });
  const onTabAuxClick = useStableCallback(handleTabAuxClick);
  const onTabContextMenu = useStableCallback(
    (event: ReactMouseEvent, surface: RightPanelSurface) => {
      void handleTabContextMenu(event, surface);
    },
  );

  // A newly active tab, or tabs that start overflowing, can sit outside the scrolled strip.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- scrolls the active tab DOM node into view after it changes or the tab strip starts overflowing
  useEffect(() => {
    if (!props.activeSurfaceId || !tabScrollState.hasOverflow) return;
    const activeTab = tabListRef.current?.querySelector<HTMLElement>("[data-active-tab='true']");
    activeTab?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [props.activeSurfaceId, tabScrollState.hasOverflow]);

  const attachTabStrip = (strip: HTMLDivElement | null) => {
    const list = strip?.querySelector<HTMLDivElement>("[data-right-panel-tab-list]");
    const viewport = tabScrollViewport(list ?? null);
    if (!strip || !list || !viewport) return;
    tabListRef.current = list;

    const update = () => updateTabScrollState(viewport, strip.clientWidth);
    // Only a vertical mouse wheel is translated. Horizontal input scrolls natively, since
    // consuming it keeps Chromium from starting the gesture scroll that swipe navigation tracks.
    const handleWheel = (event: WheelEvent) => {
      if (event.ctrlKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
      let delta = event.deltaY;
      if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) delta *= 16;
      if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE) delta *= viewport.clientWidth;

      const previousScrollLeft = viewport.scrollLeft;
      viewport.scrollLeft += delta;
      if (viewport.scrollLeft === previousScrollLeft) return;
      event.preventDefault();
      update();
    };

    const content = viewport.firstElementChild;
    const stopObserving = observeResize(
      content ? [strip, viewport, content] : [strip, viewport],
      update,
    );
    viewport.addEventListener("scroll", update, { passive: true });
    viewport.addEventListener("wheel", handleWheel, { passive: false });
    update();

    return () => {
      tabListRef.current = null;
      stopObserving();
      viewport.removeEventListener("scroll", update);
      viewport.removeEventListener("wheel", handleWheel);
    };
  };

  return (
    <PreviewPanelShell
      workspaceArea
      workspaceFocusKey={`panel:${props.environmentId}:${props.activeSurfaceId ?? "empty"}`}
      workspaceLabel={
        focusedSurface
          ? gt`Right panel: ${{
              title: surfaceTitle(focusedSurface, props.terminalLabelsById, messages),
            }}`
          : gt`Right panel`
      }
      mode={props.mode}
      {...(props.maximized !== undefined ? { maximized: props.maximized } : {})}
      {...(props.open !== undefined ? { open: props.open } : {})}
      {...(props.restoreFocusOnUnmount
        ? { restoreFocusOnUnmount: props.restoreFocusOnUnmount }
        : {})}
      {...(props.widthStorageKey !== undefined ? { widthStorageKey: props.widthStorageKey } : {})}
      {...(props.inlineSize ? { inlineSize: props.inlineSize } : {})}
    >
      <div
        className={cn(
          "flex h-[var(--workspace-topbar-height)] min-h-[var(--workspace-topbar-height)] shrink-0 items-center gap-1 pl-2",
          props.mode === "inline" ? "pr-28" : "pr-2",
          props.mode === "inline" && props.maximized && COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS,
        )}
        data-right-panel-tabbar
      >
        {props.onBack ? (
          <Button
            aria-label={gt`Back to the conversation`}
            className="shrink-0"
            onClick={props.onBack}
            size="icon-sm"
            variant="ghost"
          >
            <ArrowLeft />
          </Button>
        ) : null}
        <div ref={attachTabStrip} className="flex h-full min-w-0 flex-1 items-center gap-1">
          <ScrollArea
            radius="none"
            hideScrollbars
            scrollFade
            className="min-w-0 flex-1"
            data-right-panel-tab-list
            onKeyDown={(event) => {
              if (!hasSelection || event.key !== "Escape" || event.defaultPrevented) return;
              event.preventDefault();
              event.stopPropagation();
              clearSelection();
            }}
          >
            <div className="flex h-full w-max min-w-full items-center gap-1 in-data-dragging-selection:overflow-x-clip">
              <SortableTabList
                key={props.selectionScope}
                surfaces={props.surfaces}
                selectedIds={selectedIds}
                onClearSelection={clearSelection}
                onMove={props.onMoveSurfaces}
              >
                {props.surfaces.map((surface) => {
                  return (
                    <RightPanelTab
                      key={surface.id}
                      surface={surface}
                      dragDisabled={!props.onMoveSurfaces}
                      active={surface.id === props.activeSurfaceId}
                      selected={selectedIds.includes(surface.id)}
                      tabListRef={tabListRef}
                      title={surfaceTitle(surface, props.terminalLabelsById, messages)}
                      theme={resolvedTheme}
                      environmentId={props.environmentId}
                      subagentsStatus={props.subagentsStatus}
                      onActivate={onActivateTab}
                      onKeepFile={onKeepFileTab}
                      onClose={onCloseTab}
                      onAuxClick={onTabAuxClick}
                      onContextMenu={onTabContextMenu}
                    />
                  );
                })}
              </SortableTabList>
              {props.open !== false && canAddSurface ? (
                <Menu open={addSurfaceMenuOpen} onOpenChange={setAddSurfaceMenuOpen}>
                  <MenuTrigger
                    ref={addSurfaceTriggerRef}
                    render={
                      <Button
                        aria-label={gt`Add a panel`}
                        className="shrink-0"
                        size="icon-xs"
                        variant="ghost-muted"
                      />
                    }
                  >
                    <Plus className="size-3.5" />
                  </MenuTrigger>
                  <MenuPopup
                    align="start"
                    side="bottom"
                    sideOffset={6}
                    onKeyDownCapture={handleAddSurfaceMenuKeyDown}
                  >
                    {addSurfaceActions.map((action) => {
                      const Icon = action.icon;
                      return (
                        <MenuItem
                          key={action.shortcut}
                          onClick={action.onClick}
                          aria-keyshortcuts={action.shortcut}
                        >
                          <Icon />
                          {action.label}
                          <MenuShortcut>{action.shortcut}</MenuShortcut>
                        </MenuItem>
                      );
                    })}
                  </MenuPopup>
                </Menu>
              ) : null}
            </div>
          </ScrollArea>
          {tabScrollState.hasOverflow ? (
            <div
              className="flex shrink-0 items-center gap-0.5 [-webkit-app-region:no-drag]"
              role="group"
              aria-label={gt`Scroll panel tabs`}
            >
              <SharedTooltipTrigger
                render={
                  <span className="inline-flex">
                    <Button
                      aria-label={gt`Scroll tabs left`}
                      disabled={!tabScrollState.canScrollLeft}
                      onClick={() => scrollTabs(-1)}
                      size="icon-xs"
                      variant="ghost"
                    >
                      <ChevronLeft />
                    </Button>
                  </span>
                }
                label={
                  <>
                    <T>Scroll tabs left</T>
                  </>
                }
              />
              <SharedTooltipTrigger
                render={
                  <span className="inline-flex">
                    <Button
                      aria-label={gt`Scroll tabs right`}
                      disabled={!tabScrollState.canScrollRight}
                      onClick={() => scrollTabs(1)}
                      size="icon-xs"
                      variant="ghost"
                    >
                      <ChevronRight />
                    </Button>
                  </span>
                }
                label={
                  <>
                    <T>Scroll tabs right</T>
                  </>
                }
              />
            </div>
          ) : null}
        </div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col" data-right-panel-surface-content>
        {props.activeSurfaceId === null ? (
          <RightPanelStartPage open={props.open ?? true} actions={addSurfaceActions} />
        ) : (
          props.children
        )}
      </div>
    </PreviewPanelShell>
  );
}
