const LONG_PRESS_MS = 500;
const MOVE_TOLERANCE_PX = 10;

/**
 * Opens an element's context menus with a long press. iOS sends no `contextmenu` event for one, so
 * this sends it; where the browser sends its own, that one wins.
 */
export function attachTouchContextMenu(element: HTMLElement | null) {
  if (element === null) return;
  let press: { readonly timer: number; readonly x: number; readonly y: number } | null = null;
  const end = () => {
    if (press !== null) window.clearTimeout(press.timer);
    press = null;
  };
  const start = (event: PointerEvent) => {
    end();
    const { target, clientX, clientY } = event;
    if (event.pointerType !== "touch" || !event.isPrimary || !(target instanceof Element)) return;
    const timer = window.setTimeout(() => {
      press = null;
      const menu = new PointerEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX,
        clientY,
        pointerType: "touch",
      });
      if (target.dispatchEvent(menu)) return;
      // The finger is still down. Unless its lift is cancelled, the browser follows it with a
      // mouse press and a click, which would close the menu and open the row under it.
      const lifted = new AbortController();
      const lift = (event: TouchEvent) => {
        lifted.abort();
        if (event.type === "touchend") event.preventDefault();
      };
      const options = { capture: true, passive: false, signal: lifted.signal };
      window.addEventListener("touchend", lift, options);
      window.addEventListener("touchcancel", lift, options);
    }, LONG_PRESS_MS);
    press = { timer, x: clientX, y: clientY };
  };
  const move = (event: PointerEvent) => {
    if (press === null) return;
    if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > MOVE_TOLERANCE_PX) end();
  };
  element.addEventListener("pointerdown", start);
  element.addEventListener("pointermove", move);
  element.addEventListener("pointerup", end);
  element.addEventListener("pointercancel", end);
  element.addEventListener("contextmenu", end, true);
  return () => {
    end();
    element.removeEventListener("pointerdown", start);
    element.removeEventListener("pointermove", move);
    element.removeEventListener("pointerup", end);
    element.removeEventListener("pointercancel", end);
    element.removeEventListener("contextmenu", end, true);
  };
}
