/** The easing of every panel, so what a panel pushes keeps its distance from the panel's edge. */
export const GLIDE_EASING = "cubic-bezier(0, 0, 0.2, 1)";
const GLIDE_ID = "z3code-glide";

const glides = new WeakMap<Element, Animation>();

/** Starts the element at an offset from where it now is and moves it home. */
export function glideFrom(
  element: HTMLElement,
  from: { readonly x: number; readonly y: number },
  durationMs: number,
  fadeIn = false,
) {
  if (Math.abs(from.x) < 1 && Math.abs(from.y) < 1 && !fadeIn) return;
  const animation = element.animate(
    [
      { translate: `${from.x}px ${from.y}px`, ...(fadeIn ? { opacity: 0 } : {}) },
      { translate: "none", ...(fadeIn ? { opacity: 1 } : {}) },
    ],
    { duration: durationMs, easing: GLIDE_EASING },
  );
  animation.id = GLIDE_ID;
  glides.set(element, animation);
}

export function stopGlide(element: Element) {
  glides.get(element)?.cancel();
}

/** How far a glide under way has come, or 1 when the element rests. */
export function glideProgress(element: Element): number {
  const animation = glides.get(element);
  return animation?.playState === "running"
    ? (animation.effect?.getComputedTiming().progress ?? 1)
    : 1;
}

/** Resolves once nothing glides, for work that would otherwise re-render the page mid-motion. */
export async function waitForGlides(): Promise<void> {
  if (typeof document === "undefined" || typeof document.getAnimations !== "function") return;
  await Promise.allSettled(
    document
      .getAnimations()
      .filter((animation) => animation.id === GLIDE_ID)
      .map((animation) => animation.finished),
  );
}
