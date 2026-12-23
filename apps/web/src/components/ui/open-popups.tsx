import { createContext, use, useEffect, useRef, type RefObject } from "react";

type PopupActionsRef = RefObject<{ close: () => void } | null>;

// One entry per mounted popup; a submenu's popup shares its root menu's actions.
const openPopups = new Set<{ actionsRef: PopupActionsRef }>();
const PopupActionsContext = createContext<PopupActionsRef | null>(null);

/**
 * Popups sit above dialogs so they can open inside one. A dialog opened from the keyboard gets no
 * outside press to dismiss popups opened before it, so it closes them here.
 */
export function closeOpenPopups(): void {
  for (const { actionsRef } of Array.from(openPopups)) actionsRef.current?.close();
}

/** Gives a popup root the actions ref its popup registers with while open. */
export function usePopupActionsRef<Actions extends { close: () => void }>(
  actionsRef: RefObject<Actions | null> | undefined,
): RefObject<Actions | null> {
  const localActionsRef = useRef<Actions | null>(null);
  return actionsRef ?? localActionsRef;
}

export const PopupActionsProvider = PopupActionsContext;

/** Lets Back on a phone close what is on top instead of leaving the page under it. */
export function watchPhoneBack(close: () => void): (() => void) | undefined {
  if (!("CloseWatcher" in window)) return;
  // With a keyboard and mouse the browser's close request is Escape, which popups handle themselves.
  if (!window.matchMedia("(pointer: coarse)").matches) return;
  let watcher: CloseWatcher;
  const watch = () => {
    watcher = new CloseWatcher();
    watcher.onclose = () => {
      // A watcher answers once, and a popup that asks before it closes is still open.
      watch();
      close();
    };
  };
  watch();
  return () => watcher.destroy();
}

function useCloseOnBack(actionsRef: PopupActionsRef | null): void {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- holds the browser's close request while the popup is mounted
  useEffect(() => {
    if (!actionsRef) return;
    return watchPhoneBack(() => actionsRef.current?.close());
  }, [actionsRef]);
}

/** Rendered inside a dialog's portal while the dialog is open. */
export function CloseOnBack(): null {
  useCloseOnBack(use(PopupActionsContext));
  return null;
}

/** Rendered inside a popup's portal, so it is mounted exactly while the popup is open. */
export function OpenPopupRegistration(): null {
  const actionsRef = use(PopupActionsContext);
  useCloseOnBack(actionsRef);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tracks this popup in the module-level set while it is mounted
  useEffect(() => {
    if (!actionsRef) return;
    const entry = { actionsRef };
    openPopups.add(entry);
    return () => {
      openPopups.delete(entry);
    };
  }, [actionsRef]);
  return null;
}
