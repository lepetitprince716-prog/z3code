import { useEffect, useState } from "react";

import { observeResize } from "~/lib/observeResize";

/** At the top right unless something has its controls there. `top` is set when it goes under them. */
export type ToastPlacement = { edge: "top"; top?: number } | { edge: "bottom" };

type Box = Pick<DOMRect, "top" | "bottom" | "left" | "right">;

const TOP: ToastPlacement = { edge: "top" };
const BOTTOM: ToastPlacement = { edge: "bottom" };
const GAP = 12;
const TOPBAR_HEIGHT = 52;
/** The close button and the actions beside it sit in this strip along a dialog's or sheet's top edge. */
const DIALOG_HEADER_HEIGHT = 56;
/** A page in a dialog, such as Settings, also has the actions of its first group up there. */
const PAGE_HEADER_HEIGHT = 144;
/** Two lines of text, for a toast that has not been measured yet. */
const TOAST_HEIGHT = 64;

const LAYER =
  ':is([data-slot$="dialog-popup"], [data-slot="sheet-popup"][data-open]):not([data-ending-style])';
/** The row of actions over a file in the right panel. */
const PANEL_TOOLBAR = "[data-surface-subheader]";

const overlaps = (a: Box, b: Box) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** Keeps the current placement while it is free, so a toast stays put when a dialog closes. */
function choosePlacement(current: ToastPlacement, viewport: HTMLElement): ToastPlacement {
  const layer = Array.from(document.querySelectorAll(LAYER)).at(-1);
  const toolbar = (layer ?? document).querySelector(PANEL_TOOLBAR)?.getBoundingClientRect();
  const top: Box[] = toolbar ? [toolbar] : [];
  let footer: Box | undefined;
  let mayUseBottom = false;
  if (layer) {
    const popup = layer.getBoundingClientRect();
    top.push({
      ...popup.toJSON(),
      bottom:
        popup.top +
        Number.parseFloat(getComputedStyle(layer).paddingTop) +
        (layer.hasAttribute("data-app-modal") ? PAGE_HEADER_HEIGHT : DIALOG_HEADER_HEIGHT),
    });
    footer = layer.querySelector('[data-slot$="dialog-footer"]')?.getBoundingClientRect();
    // At the bottom of a sheet or the page are the message box and the buttons that answer.
    mayUseBottom = layer.getAttribute("data-slot") !== "sheet-popup";
  }
  const controls = footer ? [...top, footer] : top;
  const { left, right } = viewport.getBoundingClientRect();
  const height =
    Number.parseFloat(viewport.style.getPropertyValue("--toast-frontmost-height")) || TOAST_HEIGHT;
  const isFree = (placement: ToastPlacement) => {
    const edge =
      placement.edge === "bottom"
        ? window.innerHeight - GAP - height
        : (placement.top ?? TOPBAR_HEIGHT + GAP);
    const toast = { left, right, top: edge, bottom: edge + height };
    return !controls.some((box) => overlaps(toast, box));
  };
  return (
    [current, TOP, ...(mayUseBottom ? [BOTTOM] : [])].find(isFree) ?? {
      edge: "top",
      top: Math.max(...top.map((box) => box.bottom)) + GAP,
    }
  );
}

/** Moves the toasts out of the way of the controls of whatever is in front. */
export function useToastPlacement(hasToasts: boolean) {
  // State rather than a ref: the viewport's portal mounts after the first effects have run.
  const [viewport, setViewport] = useState<HTMLDivElement | null>(null);
  const [placement, setPlacement] = useState(TOP);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- dialogs and panels open and move outside this tree, so their place is read from the page
  useEffect(() => {
    if (!hasToasts || !viewport) return;
    let current = TOP;
    const place = () => {
      current = choosePlacement(current, viewport);
      setPlacement(current);
    };
    // Reports once on its own when it starts observing.
    const stopObserving = observeResize(document.documentElement, place);
    let frame = 0;
    const placeSoon = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    };
    const layers = new MutationObserver(placeSoon);
    layers.observe(document.body, {
      childList: true,
      subtree: true,
      attributeFilter: ["data-open", "data-ending-style"],
    });
    // A sheet slides in from outside the window.
    document.addEventListener("transitionend", placeSoon);
    return () => {
      stopObserving();
      layers.disconnect();
      document.removeEventListener("transitionend", placeSoon);
      cancelAnimationFrame(frame);
    };
  }, [hasToasts, viewport]);

  return { viewportRef: setViewport, placement };
}
