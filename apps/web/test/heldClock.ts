import { vi } from "vite-plus/test";

/**
 * `performance.now()` that a test can hold and move on, for a rule about how soon something
 * happens: on a busy machine the steps of the test alone take longer than that.
 */
export function heldClock() {
  const now = performance.now.bind(performance);
  let skipped = 0;
  let held: number | null = null;
  const clock = vi.spyOn(performance, "now").mockImplementation(() => (held ?? now()) + skipped);
  return {
    hold: () => void (held = now()),
    /** Lets time run again, `ms` later than it would be. */
    skip: (ms: number) => {
      held = null;
      skipped += ms;
    },
    [Symbol.dispose]: () => clock.mockRestore(),
  };
}
