import type { KeybindingCommand, ResolvedKeybindingsConfig } from "@t3tools/contracts";
import { useEffect, useEffectEvent } from "react";
import { isCommandPaletteOpen } from "../../commandPaletteBus";
import { resolveChatShortcutCommand, type ShortcutMatchContext } from "../../keybindings";
import { isElementOfAnyWindow } from "../../lib/ownerWindow";
import { isTerminalCloseConfirmPending } from "../../lib/terminalCloseConfirm";
import {
  preventRepeatedTerminalCloseShortcut,
  preventTerminalCloseShortcut,
} from "../../lib/terminalCloseShortcut";
import { getTerminalFocusOwner, type TerminalFocusOwner } from "../../lib/terminalFocus";
import type { ComposerHandleRef } from "../../composerHandleContext";
import { isRightPanelShortcutBlockedByContextMenu } from "../../shortcuts/rightPanelShortcuts";
import type { BranchToolbarHandle } from "../BranchToolbar";
import { isInboxPanelOpen } from "../inbox/inboxStore";
import { isInsideComposerFloatingLayer } from "./composerEventScope";
import {
  shouldTypeToFocusComposer,
  TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR,
} from "./composerFocusRedirect";
import { COMPOSER_SHORTCUT_COMMANDS, composerShortcutCommands } from "./composerShortcuts";

/** Returning false lets the key through, except for cycling while a terminal owns focus. */
export type ChatShortcutHandler = (context: {
  readonly event: KeyboardEvent;
  readonly terminalFocusOwner: TerminalFocusOwner | null;
}) => boolean | void;

export type ChatShortcutCommands = Partial<Record<KeybindingCommand, ChatShortcutHandler>>;

/** Window-level commands the main chat still runs while focus is in its side chat pane. */
const SIDE_CHAT_PANE_COMMANDS: ReadonlySet<KeybindingCommand> = new Set([
  "rightPanel.toggle",
  "rightPanel.close",
  "rightPanel.toggleMaximized",
]);
const APPROVAL_COMMANDS: ReadonlySet<KeybindingCommand> = new Set([
  "approval.accept",
  "approval.decline",
]);
/** A side chat's own commands, run from anywhere in its pane: its requests, find and queue. */
const SIDE_CHAT_OWN_COMMANDS: ReadonlySet<KeybindingCommand> = new Set([
  ...APPROVAL_COMMANDS,
  "chat.find",
  "thread.steerQueuedMessage",
  "thread.editQueuedMessage",
]);
// The narrow right panel renders as a sheet-popup, so it must not block closing itself.
const OPEN_LAYER = `:is(${TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR}):not([data-slot="sheet-popup"])`;

// The stash and the suggestions open over the request, but only over the one of their own chat.
const COMPOSER_LAYER = '[data-composer-drawer-layer="true"]';
// A popover, such as the reason for a request, stands beside what it explains and covers nothing.
// Those of the composer, such as the model picker, open over the request.
const COVERING_LAYER = `:is(${TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR}):not([data-slot="popover-popup"]:not([data-chat-composer-floating-layer="true"])), ${COMPOSER_LAYER}`;

/** Whether something else has the chat's place in front, so its requests cannot be answered unseen. */
const isRequestCovered = (sideChatPane: Element | null) =>
  [...document.querySelectorAll<HTMLElement>(COVERING_LAYER)].some((layer) =>
    layer.matches(COMPOSER_LAYER)
      ? layer.dataset.sideChat === sideChatPane?.getAttribute("data-side-chat-pane")
      : !layer.contains(sideChatPane),
  );

/**
 * Whether something in front of the chat keeps the key from its request. The message box can hold
 * the focus behind such a layer, and must not take the key as a new line either.
 */
function isKeyForCoveredRequest(
  command: KeybindingCommand,
  event: KeyboardEvent,
  context: ShortcutMatchContext,
  sideChatPane: Element | null,
): boolean {
  if (!APPROVAL_COMMANDS.has(command) || !isRequestCovered(sideChatPane)) return false;
  if (context.composerFocus) {
    event.preventDefault();
    event.stopPropagation();
  }
  return true;
}

// The mobile sidebar is a layer of the app, not a popup a chat opened.
const PORTALLED_POPUP = `${OPEN_LAYER}:not([data-slot="sidebar"])`;

// Popups portal out of the side chat pane, so DOM ancestry cannot name their chat;
// the embedded pane that last took focus or a pointer press owns them instead.
const popupOwners = new WeakMap<Document, Element>();
const embeddedPanes = new Set<Element>();

function isInsidePortalledPopup(target: Element): boolean {
  return isInsideComposerFloatingLayer(target) || target.closest(PORTALLED_POPUP) !== null;
}

function trackPopupOwner(target: EventTarget | null) {
  if (!isElementOfAnyWindow(target) || target.hasAttribute("data-base-ui-focus-guard")) return;
  const pane = target.closest("[data-side-chat-pane]");
  if (pane === null && isInsidePortalledPopup(target)) return;
  if (pane && embeddedPanes.has(pane)) popupOwners.set(target.ownerDocument, pane);
  else popupOwners.delete(target.ownerDocument);
}

const onPopupOwnerEvent = (event: Event) => trackPopupOwner(event.target);

/** Whether a key event belongs to a side chat: pressed in its pane or in a popup it opened. */
export function isSideChatShortcutTarget(target: EventTarget | null): boolean {
  return sideChatOwnerFor(target) !== null;
}

/**
 * Whether a side chat's key was pressed in its pane or a composer popup. Its other popups,
 * such as a message menu, keep their keys: neither chat acts on them.
 */
export function isSideChatCommandTarget(target: EventTarget | null): boolean {
  return (
    isElementOfAnyWindow(target) &&
    (target.closest("[data-side-chat-pane]") !== null || isInsideComposerFloatingLayer(target))
  );
}

function sideChatOwnerFor(target: EventTarget | null): Element | null {
  if (!isElementOfAnyWindow(target)) return null;
  const pane = target.closest("[data-side-chat-pane]");
  if (pane) return pane;
  const popupOwner = popupOwners.get(target.ownerDocument);
  return popupOwner?.isConnected &&
    isInsidePortalledPopup(target) &&
    popupOwner.closest("[inert]") === null
    ? popupOwner
    : null;
}

interface ChatShortcutsInput {
  readonly enabled: boolean;
  /**
   * A side chat inside another chat handles its pane's find and queue, composer chords, and
   * the popups it portals out via a capture listener on `window`, while keeping Escape find
   * dismissal on its pane and leaving non-composer window shortcuts to the outer chat.
   */
  readonly embedded?: boolean;
  readonly composerElement?: HTMLElement | null;
  readonly keybindings: ResolvedKeybindingsConfig;
  readonly scriptKeybindings: ResolvedKeybindingsConfig;
  readonly getShortcutContext: (target: EventTarget | null) => ShortcutMatchContext & {
    readonly modelPickerOpen: boolean;
  };
  readonly threadFindActive: boolean;
  /** Takes type-to-focus keys and the composer and branch toolbar chords. */
  readonly composerRef: ComposerHandleRef;
  readonly branchToolbarRef: { readonly current: BranchToolbarHandle | null };
  readonly closeThreadFind: () => void;
  readonly commands: ChatShortcutCommands;
  /** Handles commands not in `commands`, such as project scripts. */
  readonly fallback: (command: KeybindingCommand) => ChatShortcutHandler | undefined;
}

/**
 * The chat's window keyboard shortcuts, plus Escape closing thread find.
 * Listeners attach once; the effect events read the latest input, so handlers
 * act on the current render without re-registering on every change.
 */
export function useChatShortcuts(input: ChatShortcutsInput) {
  const embedded = input.embedded === true;
  const composerElement = embedded ? (input.composerElement ?? null) : null;
  const handleShortcut = useEffectEvent((event: KeyboardEvent) => {
    if (event.target instanceof Element && event.target.closest("[data-keybinding-capture]")) {
      return;
    }
    const { keybindings } = input;
    if (preventRepeatedTerminalCloseShortcut(event, keybindings)) {
      event.stopPropagation();
      return;
    }
    if (input.threadFindActive && event.key === "Escape") return;
    if (isTerminalCloseConfirmPending() && preventTerminalCloseShortcut(event, keybindings)) {
      event.stopPropagation();
      return;
    }
    if (!input.enabled || isCommandPaletteOpen() || isInboxPanelOpen()) return;
    const inSideChatPane = sideChatOwnerFor(event.target) !== null;
    const terminalFocusOwner = getTerminalFocusOwner();
    if (event.defaultPrevented && terminalFocusOwner === null) return;
    let cachedShortcutContext: ReturnType<ChatShortcutsInput["getShortcutContext"]> | undefined;
    const getShortcutContext = () => {
      if (cachedShortcutContext === undefined) {
        cachedShortcutContext = input.getShortcutContext(event.target);
      }
      return cachedShortcutContext;
    };

    if (!inSideChatPane && shouldTypeToFocusComposer(event)) {
      const shortcutContext = getShortcutContext();
      if (
        !shortcutContext.terminalFocus &&
        !shortcutContext.modelPickerOpen &&
        input.composerRef.current?.insertTextAtEnd(event.key) === true
      ) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
    }

    const command = resolveChatShortcutCommand(event, keybindings, input.scriptKeybindings, {
      ...(input.scriptKeybindings.length === 0
        ? {
            matchCommand: (candidate) =>
              inSideChatPane
                ? SIDE_CHAT_PANE_COMMANDS.has(candidate)
                : input.commands[candidate] !== undefined ||
                  COMPOSER_SHORTCUT_COMMANDS.has(candidate) ||
                  input.fallback(candidate) !== undefined,
          }
        : {}),
      readContext: getShortcutContext,
    });
    if (!command || (inSideChatPane && !SIDE_CHAT_PANE_COMMANDS.has(command))) return;
    if (isRightPanelShortcutBlockedByContextMenu(command)) return;
    const isBlockedByOpenLayer =
      command === "rightPanel.close" ||
      command === "rightPanel.toggle" ||
      command === "rightPanel.toggleMaximized" ||
      command === "terminal.toggle";
    if (isBlockedByOpenLayer && document.querySelector(OPEN_LAYER) !== null) return;
    if (isKeyForCoveredRequest(command, event, getShortcutContext(), null)) return;
    // Escape dismisses any open layer, the narrow right panel sheet included, before it stops.
    if (
      command === "thread.stop" &&
      event.key === "Escape" &&
      document.querySelector(TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR) !== null
    )
      return;
    const run =
      input.commands[command] ??
      composerShortcutCommands(input.composerRef, input.branchToolbarRef)[command] ??
      input.fallback(command);
    if (!run) return;
    if (!inSideChatPane) popupOwners.delete(document);
    const handled = run({ event, terminalFocusOwner });
    if (
      handled === false &&
      (terminalFocusOwner === null ||
        (command !== "terminal.previous" && command !== "terminal.next"))
    )
      return;
    event.preventDefault();
    event.stopPropagation();
  });
  const dismissFind = useEffectEvent((event: KeyboardEvent) => {
    if (
      event.key !== "Escape" ||
      !input.threadFindActive ||
      event.defaultPrevented ||
      event.isComposing ||
      event.keyCode === 229 ||
      isCommandPaletteOpen() ||
      (sideChatOwnerFor(event.target) !== null) !== embedded
    )
      return;
    const context = input.getShortcutContext(event.target);
    if (context.terminalFocus || context.previewFocus || context.modelPickerOpen) return;
    // The narrow right panel sheet closes on Escape and ignores defaultPrevented.
    event.preventDefault();
    event.stopPropagation();
    input.closeThreadFind();
  });
  const handleSideChatShortcut = useEffectEvent((event: KeyboardEvent, pane: HTMLElement) => {
    if (event.defaultPrevented || isCommandPaletteOpen() || isInboxPanelOpen()) return;
    if (sideChatOwnerFor(event.target) !== pane || !isSideChatCommandTarget(event.target)) return;
    const command = resolveChatShortcutCommand(event, input.keybindings, input.scriptKeybindings, {
      ...(input.scriptKeybindings.length === 0
        ? {
            matchCommand: (candidate) =>
              SIDE_CHAT_OWN_COMMANDS.has(candidate) || COMPOSER_SHORTCUT_COMMANDS.has(candidate),
          }
        : {}),
      readContext: () => input.getShortcutContext(event.target),
    });
    if (
      command &&
      isKeyForCoveredRequest(command, event, input.getShortcutContext(event.target), pane)
    )
      return;
    let run: ChatShortcutHandler | undefined;
    if (command && SIDE_CHAT_OWN_COMMANDS.has(command)) run = input.commands[command];
    else if (
      command &&
      (isInsideComposerFloatingLayer(event.target) ||
        (event.target instanceof Node && composerElement?.contains(event.target)))
    ) {
      run = composerShortcutCommands(input.composerRef, input.branchToolbarRef)[command];
    }
    if (!run || run({ event, terminalFocusOwner: null }) === false) return;
    event.preventDefault();
    event.stopPropagation();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- attaches window capture shortcut/popup-owner listeners and pane/window bubble find-dismissal listeners
  useEffect(() => {
    const pane = embedded
      ? (composerElement?.closest<HTMLElement>("[data-side-chat-pane]") ?? null)
      : null;
    const target: Pick<HTMLElement, "addEventListener" | "removeEventListener"> | null = embedded
      ? pane
      : window;
    if (!target) return;
    if (pane) {
      if (embeddedPanes.size === 0) {
        window.addEventListener("focusin", onPopupOwnerEvent, true);
        window.addEventListener("pointerdown", onPopupOwnerEvent, true);
      }
      embeddedPanes.add(pane);
      trackPopupOwner(window.document.activeElement);
    }
    const onKeyDownCapture = (event: KeyboardEvent) =>
      pane ? handleSideChatShortcut(event, pane) : handleShortcut(event);
    const onKeyDown = (event: KeyboardEvent) => dismissFind(event);
    window.addEventListener("keydown", onKeyDownCapture, true);
    target.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDownCapture, true);
      target.removeEventListener("keydown", onKeyDown);
      if (pane) {
        embeddedPanes.delete(pane);
        if (popupOwners.get(pane.ownerDocument) === pane) popupOwners.delete(pane.ownerDocument);
        if (embeddedPanes.size === 0) {
          window.removeEventListener("focusin", onPopupOwnerEvent, true);
          window.removeEventListener("pointerdown", onPopupOwnerEvent, true);
        }
      }
    };
  }, [composerElement, embedded]);
}
