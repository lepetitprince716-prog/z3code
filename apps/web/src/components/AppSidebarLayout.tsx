import { useAtomValue } from "@effect/atom-react";
import { useGT } from "gt-react";
import * as Schema from "effect/Schema";
import {
  useEffect,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  useLocation,
  useMatches,
  useRouter,
  type AnyRouter,
  type RouterHistory,
} from "@tanstack/react-router";

import { moveWorkspaceFocus, workspaceAreaProps } from "../lib/workspaceFocus";
import { isCommandPaletteOpen } from "../commandPaletteBus";
import {
  releaseThreadUndoShortcut,
  threadUndoClaimsShortcut,
  undoLatestThreadAction,
} from "../hooks/showThreadUndoNotice";
import { getLocalStorageItem, removeLocalStorageItem } from "../hooks/useLocalStorage";
import {
  isRichTextBoldShortcut,
  isSidebarToggleShortcut,
  resolveShortcutCommand,
  shortcutLabelForCommand,
} from "../keybindings";
import { isEditableFocused } from "../lib/editableFocus";
import { isPreviewFocused } from "../lib/previewFocus";
import { isTerminalFocused } from "../lib/terminalFocus";
import { isModelPickerOpen } from "../modelPickerVisibility";
import { isRightPanelOpen } from "../rightPanelStore";
import { selectThreadTerminalUiState, useTerminalUiStateStore } from "../terminalUiStateStore";
import { cn } from "../lib/utils";
import { primaryServerKeybindingsAtom } from "../state/server";
import { useClientSettings, useEnvironmentIdentificationMode } from "../hooks/useSettings";
import { PHONE_LAYOUT_QUERY } from "../hooks/useMediaQuery";
import { usePanelAnimationSettings, usePanelNavigationSuppression } from "../panelAnimations";
import { BackgroundThreadAnnouncer } from "./BackgroundThreadAnnouncer";
import ThreadSidebar from "./Sidebar";
import { WaitingCount } from "./sidebar/WaitingCount";
import { InboxHost } from "./inbox/InboxHost";
import { toggleInbox } from "./inbox/inboxStore";
import { openNextWaitingThread, waitingThreadCountAtom } from "./sidebar/waitingThreads";
import { SidebarBrandWidthProbe } from "./sidebar/SidebarChrome";
import { isAppModalPage } from "./sidebar/mainAppLocation";
import { holdPageUnderList, releasePageUnderList } from "./sidebar/pageUnderList";
import type { SidebarRouteReveal } from "./sidebar/routeReveal";
import { useSidebarStageBackdropVariant } from "./SidebarStageBackdrop";
import {
  clampThreadSidebarWidth,
  resolveInitialThreadSidebarWidth,
  resolveThreadSidebarMaximumWidth,
  resolveThreadSidebarMinimumWidth,
  THREAD_MAIN_CONTENT_MIN_WIDTH,
  THREAD_SIDEBAR_WIDTH_STORAGE_KEY,
} from "./threadSidebarWidth";
import {
  Sidebar,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
  useSidebarVisibility,
} from "./ui/sidebar";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { registerCommands } from "../shortcuts/dispatcher";
import { resolveThreadRouteRef } from "../threadRoutes";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";

function subscribeToViewportWidth(onChange: () => void): () => void {
  window.addEventListener("resize", onChange);
  return () => window.removeEventListener("resize", onChange);
}

function readViewportWidth(): number {
  return window.innerWidth;
}

function readInitialThreadSidebarWidth(): number {
  try {
    return resolveInitialThreadSidebarWidth(
      getLocalStorageItem(THREAD_SIDEBAR_WIDTH_STORAGE_KEY, Schema.Finite),
    );
  } catch (error) {
    console.error("Could not read persisted thread sidebar width.", error);
    return resolveInitialThreadSidebarWidth(null);
  }
}

function readUsagePageOpen(router: AnyRouter) {
  return router.state.location.pathname === "/usage";
}

function isKeybindingCaptureTarget(event: KeyboardEvent) {
  return event.target instanceof HTMLElement && event.target.closest("[data-keybinding-capture]");
}

function readRoutePanelsOpen(router: AnyRouter) {
  const routeThreadRef = resolveThreadRouteRef(router.state.matches.at(-1)?.params ?? {});
  if (!routeThreadRef) return { terminalOpen: false, rightPanelOpen: false };
  return {
    terminalOpen: selectThreadTerminalUiState(
      useTerminalUiStateStore.getState().terminalUiStateByThreadKey,
      routeThreadRef,
    ).terminalOpen,
    rightPanelOpen: isRightPanelOpen(routeThreadRef),
  };
}

function registerNavigationHistoryCommands(router: AnyRouter): () => void {
  return registerCommands(
    {
      "navigation.back": (event) => {
        event.preventDefault();
        event.stopPropagation();
        window.history.back();
      },
      "navigation.forward": (event) => {
        event.preventDefault();
        event.stopPropagation();
        window.history.forward();
      },
    },
    {
      capture: true,
      when: (event) => !isKeybindingCaptureTarget(event),
      context: () => ({
        ...readRoutePanelsOpen(router),
        usagePageOpen: readUsagePageOpen(router),
      }),
    },
  );
}

// Capture phase, so F6 also leaves widgets that swallow keys, such as the terminal.
function registerWorkspaceFocusCommands(router: AnyRouter): () => void {
  const move = (direction: 1 | -1) => (event: KeyboardEvent) => {
    if (event.isComposing) return false;
    // Inside a dialog the move is refused, but the key is still consumed.
    event.preventDefault();
    event.stopPropagation();
    moveWorkspaceFocus(direction);
  };
  const disposers = [
    registerCommands(
      { "workspace.focusNext": move(1), "workspace.focusPrevious": move(-1) },
      {
        capture: true,
        when: (event) => !isKeybindingCaptureTarget(event),
        context: () => readRoutePanelsOpen(router),
      },
    ),
  ];
  return () => {
    for (const dispose of disposers) dispose();
  };
}

const MODIFIER_KEYS = new Set(["Alt", "Control", "Meta", "Shift"]);

// A held key undoes once. Module state: undoing an archive navigates, and the
// hold must survive whatever that re-renders.
let heldUndoKey: string | null = null;

// Undoes the thread actions in the sidebar's notice. Settings and Usage own
// mod+z while open. Captured so mod+z reaches it before the composer's own
// undo handler consumes the key.
function registerThreadUndoCommands(
  router: AnyRouter,
  readSidebarVisible: () => boolean,
): () => void {
  const threadSidebarShown = () => !isAppModalPage(router.state.location.pathname);
  const unregister = registerCommands(
    {},
    {
      capture: true,
      when: threadSidebarShown,
      onKeyDown: (event) => {
        // Cancel a held key's repeats so they cannot fall through to the
        // editor's own undo, even after the last notice is gone.
        if (event.repeat) {
          if (event.code !== heldUndoKey) return false;
          event.preventDefault();
          event.stopPropagation();
          return true;
        }
        // A modifier tapped mid-hold leaves the held key repeating.
        if (!MODIFIER_KEYS.has(event.key)) heldUndoKey = null;
        const command = resolveShortcutCommand(
          event,
          appAtomRegistry.get(primaryServerKeybindingsAtom),
          {
            matchCommand: (candidate) => candidate === "thread.undo",
            readContext: () => ({
              terminalFocus: isTerminalFocused(),
              previewFocus: isPreviewFocused(),
              ...readRoutePanelsOpen(router),
              // A collapsed sidebar hides the notice, so text fields keep their own undo.
              editableFocus:
                isEditableFocused(event.target) &&
                !(readSidebarVisible() && threadUndoClaimsShortcut()),
              modelPickerOpen: isModelPickerOpen(),
            }),
          },
        );
        if (command !== "thread.undo") {
          if (!MODIFIER_KEYS.has(event.key)) releaseThreadUndoShortcut();
          return false;
        }
        if (isCommandPaletteOpen() || isModelPickerOpen()) return false;
        if (!undoLatestThreadAction()) return false;
        heldUndoKey = event.code;
        event.preventDefault();
        event.stopPropagation();
        return true;
      },
    },
  );
  // Pastes from a menu, dictation and drops edit text without a keypress.
  const onInput = () => {
    if (threadSidebarShown()) releaseThreadUndoShortcut();
  };
  window.addEventListener("input", onInput, true);
  return () => {
    unregister();
    window.removeEventListener("input", onInput, true);
  };
}

function registerWaitingCommands(router: AnyRouter): () => void {
  return registerCommands(
    {
      "thread.nextWaiting": (event) => {
        if (isCommandPaletteOpen()) return false;
        event.preventDefault();
        event.stopPropagation();
        openNextWaitingThread(router);
      },
      "inbox.toggle": (event) => {
        if (isCommandPaletteOpen()) return false;
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) toggleInbox();
      },
    },
    {
      capture: true,
      when: (event) => !isKeybindingCaptureTarget(event),
      context: () => readRoutePanelsOpen(router),
    },
  );
}

/**
 * The provider mirrors the visibility it renders onto its wrapper, so the committed state is
 * readable when an event arrives.
 */
function isSidebarShown(shellElement: Element): boolean {
  return (
    shellElement.closest('[data-slot="sidebar-wrapper"]')?.getAttribute("data-sidebar-state") ===
    "expanded"
  );
}

/**
 * The phone's list covers the page, so whatever opens another page also uncovers it. Going back to
 * a page that was left from the list shows the list again.
 */
function followNavigationWithPhoneList(
  router: AnyRouter,
  shellElement: Element,
  setOpenMobile: (open: boolean) => void,
): () => void {
  const history: RouterHistory = router.history;
  const leftFromList = new Set<number>();
  // The page on screen: closing Settings passes through an older entry on its way. The router
  // names it as resolved only once React is idle, which on a busy phone is well after it shows.
  let left = router.state.location.state.__TSR_index;
  const unsubscribeLoad = router.subscribe("onLoad", ({ toLocation }) => {
    left = toLocation.state.__TSR_index;
  });
  const unsubscribeHistory = history.subscribe(({ location, action }) => {
    if (action.type === "REPLACE" || !window.matchMedia(PHONE_LAYOUT_QUERY).matches) return;
    const entered = location.state.__TSR_index;
    const wasShown = isSidebarShown(shellElement);
    if (wasShown) leftFromList.add(left);
    else leftFromList.delete(left);
    if (entered > left) leftFromList.delete(entered);
    const shows = leftFromList.has(entered);
    if (shows && !wasShown) holdPageUnderList();
    else releasePageUnderList();
    setOpenMobile(shows);
  });
  return () => {
    unsubscribeLoad();
    unsubscribeHistory();
  };
}

/** Keyboard and menu commands that live as long as the app shell. */
function registerAppShellCommands(router: AnyRouter, shellElement: Element): () => void {
  const disposers = [
    registerThreadUndoCommands(router, () => isSidebarShown(shellElement)),
    registerNavigationHistoryCommands(router),
    registerWaitingCommands(router),
    registerWorkspaceFocusCommands(router),
  ];
  return () => {
    for (const dispose of disposers) dispose();
  };
}

function SidebarControl({ showSidebar }: { readonly showSidebar: boolean }) {
  const gt = useGT();
  const router = useRouter();
  const usagePageOpen = useLocation({ select: (location) => location.pathname === "/usage" });
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const { toggleSidebar, setOpenMobile } = useSidebar();
  const isSidebarVisible = useSidebarVisibility();
  const environmentIdentificationMode = useEnvironmentIdentificationMode();
  const stageBackdropVariant = useSidebarStageBackdropVariant(environmentIdentificationMode);
  const shortcutLabel = shortcutLabelForCommand(keybindings, "sidebar.toggle", {
    context: { usagePageOpen },
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window keydown listener that toggles the sidebar on its shortcut
  useEffect(() => {
    // A hidden sidebar would still save the toggle, so the shortcut does nothing without one.
    if (!showSidebar) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (
        event.target instanceof HTMLElement &&
        event.target.closest("[data-keybinding-capture]")
      ) {
        return;
      }
      if (
        isRichTextBoldShortcut(event, window.getSelection()) &&
        event.target instanceof HTMLElement &&
        event.target.closest('[data-composer-rich-text="true"]')
      ) {
        // The rich-text composer claims Mod+B only to bold selected text;
        // the toggle stays available everywhere else.
        return;
      }
      if (
        !isSidebarToggleShortcut(event, keybindings, {
          readContext: () => ({
            terminalFocus: isTerminalFocused(),
            previewFocus: isPreviewFocused(),
            ...readRoutePanelsOpen(router),
            usagePageOpen,
          }),
        })
      )
        return;

      event.preventDefault();
      event.stopPropagation();
      toggleSidebar();
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [keybindings, router, showSidebar, toggleSidebar, usagePageOpen]);

  // The control lives as long as the shell, so it carries the shell's commands. Created
  // once so re-renders never re-register them.
  const [appShellCommandsRef] = useState(() => (node: HTMLDivElement | null) => {
    if (node === null) return undefined;
    const removeCommands = registerAppShellCommands(router, node);
    const stopFollowing = followNavigationWithPhoneList(router, node, setOpenMobile);
    return () => {
      removeCommands();
      stopFollowing();
    };
  });

  return (
    <div
      ref={appShellCommandsRef}
      className="pointer-events-none fixed left-[var(--workspace-controls-left)] top-[var(--workspace-controls-top)] z-50 flex h-[var(--workspace-topbar-height)] items-center gap-1"
      data-sidebar-control=""
    >
      {showSidebar ? (
        <SharedTooltipTrigger
          render={
            <SidebarTrigger
              variant={isSidebarVisible && stageBackdropVariant ? "media-navigation" : "ghost"}
              className={cn(
                "pointer-events-auto",
                isSidebarVisible && stageBackdropVariant && "relative top-auto translate-y-0",
              )}
              aria-label={gt`Toggle sidebar`}
            />
          }
          label={
            shortcutLabel ? gt`Toggle sidebar (${{ shortcut: shortcutLabel }})` : gt`Toggle sidebar`
          }
          side="bottom"
        />
      ) : null}
      {showSidebar && !isSidebarVisible ? (
        // Phones show it in the page's own header. The sidebar carries its own count out first.
        <div className="pointer-events-auto flex transition-opacity delay-(--panel-animation-duration) duration-120 starting:opacity-0 in-data-[panel-animations=false]:transition-none phone:hidden">
          <WaitingCount />
        </div>
      ) : null}
    </div>
  );
}

export function AppSidebarLayout({
  children,
  showSidebar = true,
}: {
  children: ReactNode;
  showSidebar?: boolean;
}) {
  const gt = useGT();
  const router = useRouter();
  const [startsOnThreadList] = useState(() => router.state.location.pathname === "/");
  const someoneWaits = useAtomValue(waitingThreadCountAtom, (count) => count > 0);
  const sidebarArea = workspaceAreaProps("sidebar", 0, gt`Threads`);
  const [sidebarRouteReveal] = useState<SidebarRouteReveal>(() => ({
    observedKey: null,
    pendingKey: null,
  }));
  const { active: panelAnimationsActive, durationMs: panelAnimationDurationMs } =
    usePanelAnimationSettings();
  // The rendered route, not the location: a navigation moves the location one commit before
  // its route renders, and suppressing from there rendered the outgoing thread once more.
  const renderedPathname = useMatches({ select: (matches) => matches.at(-1)?.pathname ?? "" });
  const panelAnimationsSuppressed = usePanelNavigationSuppression(
    renderedPathname,
    panelAnimationsActive,
  );
  const routePanelAnimationsActive = panelAnimationsActive && !panelAnimationsSuppressed;
  const [sidebarWidth, setSidebarWidth] = useState(readInitialThreadSidebarWidth);
  // A clamped drag may not change width, so viewport changes need a separate subscription.
  const viewportWidth = useSyncExternalStore(subscribeToViewportWidth, readViewportWidth);
  const [brandWidth, setBrandWidth] = useState(0);
  const interfaceFontSize = useClientSettings((settings) => settings.fontSizeInterface);
  const sidebarMinimumWidth = resolveThreadSidebarMinimumWidth(brandWidth, interfaceFontSize);
  const sidebarMaximumWidth = resolveThreadSidebarMaximumWidth(viewportWidth, sidebarMinimumWidth);
  const resetSidebarWidth = () => {
    try {
      removeLocalStorageItem(THREAD_SIDEBAR_WIDTH_STORAGE_KEY);
    } catch (error) {
      console.error("Could not clear persisted thread sidebar width.", error);
    }
    setSidebarWidth(resolveInitialThreadSidebarWidth(null));
  };
  const sidebarProviderStyle = {
    "--sidebar-width": `${clampThreadSidebarWidth(sidebarWidth, sidebarMinimumWidth, sidebarMaximumWidth)}px`,
    "--panel-animation-duration": `${panelAnimationDurationMs}ms`,
  } as CSSProperties;

  return (
    <SidebarProvider
      className={cn(
        "h-dvh! min-h-0!",
        // Room beside the toggle in the header of a page whose sidebar is collapsed.
        someoneWaits &&
          "[--workspace-waiting-width:--spacing(11)] phone:[--workspace-waiting-width:0px]",
      )}
      defaultOpenMobile={startsOnThreadList}
      data-panel-animations={routePanelAnimationsActive ? "true" : "false"}
      storageKey="chat_thread_sidebar_open"
      style={sidebarProviderStyle}
    >
      {showSidebar ? (
        <>
          <SidebarBrandWidthProbe onWidthChange={setBrandWidth} />
          <Sidebar
            side="left"
            collapsible="offcanvas"
            data-app-sidebar=""
            {...sidebarArea}
            role="navigation"
            aria-label={gt`Threads`}
            resizable={{
              collapseOnResize: true,
              maxWidth: sidebarMaximumWidth,
              minWidth: sidebarMinimumWidth,
              shouldAcceptWidth: ({ currentWidth, nextWidth, wrapper }) =>
                nextWidth <= currentWidth ||
                wrapper.clientWidth - nextWidth >= THREAD_MAIN_CONTENT_MIN_WIDTH,
              storageKey: THREAD_SIDEBAR_WIDTH_STORAGE_KEY,
              onResize: setSidebarWidth,
            }}
          >
            <ThreadSidebar routeReveal={sidebarRouteReveal} />
            <SidebarRail onDoubleClick={resetSidebarWidth} />
          </Sidebar>
        </>
      ) : null}
      {children}
      <BackgroundThreadAnnouncer />
      <SidebarControl showSidebar={showSidebar} />
      <InboxHost />
    </SidebarProvider>
  );
}
