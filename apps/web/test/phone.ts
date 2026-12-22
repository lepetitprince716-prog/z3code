import { vi } from "vite-plus/test";

/**
 * Tells the page a finger points at it. A desktop browser has no Back button for popups, so `back`
 * asks the newest watcher, as Back does.
 */
export function emulatePhone() {
  const active = new Set<CloseWatcher>();
  vi.stubGlobal(
    "CloseWatcher",
    class extends CloseWatcher {
      constructor() {
        super();
        active.add(this);
      }
      override destroy() {
        active.delete(this);
        super.destroy();
      }
    },
  );
  const matchMedia = window.matchMedia.bind(window);
  const coarse = vi
    .spyOn(window, "matchMedia")
    .mockImplementation((query) => matchMedia(query === "(pointer: coarse)" ? "all" : query));
  return {
    back: () => {
      const top = Array.from(active).at(-1);
      if (!top) throw new Error("nothing watches for Back");
      active.delete(top);
      top.requestClose();
    },
    watching: () => active.size,
    [Symbol.dispose]: () => {
      coarse.mockRestore();
      vi.unstubAllGlobals();
    },
  };
}
