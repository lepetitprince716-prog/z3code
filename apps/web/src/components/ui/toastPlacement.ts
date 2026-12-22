import { useEffect, useRef, useState } from "react";

import { observeResize } from "~/lib/observeResize";

/** At the top right unless a dialog has its controls there. `top` is set when it goes under them. */
export type ToastPlacement = { edge: "top"; top?: number } | { edge: "bottom" };

type Box = Pick<DOMRect, "top" | "bottom" | "left" | "right">;

const TOP: ToastPlacement = { edge: "top" };
const BOTTOM: ToastPlacement = { edge: "bottom" };
const GAP = 12;
const TOPBAR_HEIGHT = 52;
/** The close button and the actions beside it sit in this strip along a dialog's top edge. */
const DIALOG_HEADER_HEIGHT = 56;
/** A page in a dialog, such as Settings, also has the actions of its first group up there. */
const PAGE_HEADER_HEIGHT = 144;
/** Two lines of text, for a toast that has not been measured yet. */
const TOAST_HEIGHT = 64;

const overlaps = (a: Box, b: Box) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** Keeps the current placement while it is free, so a toast stays put when a dialog closes. */
function choosePlacement(current: ToastPlacement, viewport: HTMLElement): ToastPlacement {
  const dialog = Array.from(
    document.querySelectorAll('[data-slot$="dialog-popup"]:not([data-ending-style])'),
  ).at(-1);
  if (!dialog) return current;
  const popup = dialog.getBoundingClientRect();
  const headerBottom =
    popup.top +
    Number.parseFloat(getComputedStyle(dialog).paddingTop) +
    (dialog.hasAttribute("data-app-modal") ? PAGE_HEADER_HEIGHT : DIALOG_HEADER_HEIGHT);
  const footer = dialog.querySelector('[data-slot$="dialog-footer"]')?.getBoundingClientRect();
  const { left, right } = viewport.getBoundingClientRect();
  const height =
    Number.parseFloat(viewport.style.getPropertyValue("--toast-frontmost-height")) || TOAST_HEIGHT;
  const isFree = (placement: ToastPlacement) => {
    const top =
      placement.edge === "bottom"
        ? window.innerHeight - GAP - height
        : (placement.top ?? TOPBAR_HEIGHT + GAP);
    const toast = { left, right, top, bottom: top + height };
    return (
      !overlaps(toast, { ...popup.toJSON(), bottom: headerBottom }) &&
      !(footer && overlaps(toast, footer))
    );
  };
  return [current, TOP, BOTTOM].find(isFree) ?? { edge: "top", top: headerBottom + GAP };
}

/** Moves the toasts out of the way of the controls of whichever dialog is in front. */
export function useToastPlacement(hasToasts: boolean) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [placement, setPlacement] = useState(TOP);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- dialogs open and move outside this tree, so their place is read from the page
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!hasToasts || !viewport) return;
    let current = TOP;
    const place = () => {
      current = choosePlacement(current, viewport);
      setPlacement(current);
    };
    // Reports once on its own when it starts observing.
    const stopObserving = observeResize(document.documentElement, place);
    // Dialogs mount as children of the body.
    const portals = new MutationObserver(place);
    portals.observe(document.body, { childList: true });
    return () => {
      stopObserving();
      portals.disconnect();
    };
  }, [hasToasts]);

  return { viewportRef, placement };
}
