import { AtomRegistry } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";

const { countAtom } = await vi.hoisted(async () => {
  const { Atom } = await import("effect/reactivity");
  return { countAtom: Atom.make(0) };
});
vi.mock(
  import("../sidebar/waitingThreads"),
  () => ({ waitingThreadCountAtom: countAtom }) as never,
);
vi.mock(import("./Inbox"), () => ({ Inbox: () => null }) as never);

import { useInboxStore } from "./inboxStore";
import { startWaitingSignal } from "./waitingSignal";

it("puts the count on the tab icon and the app's icon, and loads the list once something waits", async () => {
  const icon = document.createElement("link");
  icon.rel = "icon";
  icon.href = "/favicon.ico";
  document.querySelector('link[rel="icon"]')?.remove();
  document.head.append(icon);
  const original = icon.href;
  const setAppBadge = vi.fn(async () => {});
  Object.defineProperty(navigator, "setAppBadge", { value: setAppBadge, configurable: true });
  const registry = AtomRegistry.make();
  const stop = startWaitingSignal(registry);
  expect(setAppBadge).toHaveBeenLastCalledWith(0);
  expect(icon.href).toBe(original);
  expect(useInboxStore.getState().loaded).toBe(false);

  registry.set(countAtom, 3);
  await vi.waitFor(() => expect(icon.href).toMatch(/^data:image\/png/));
  expect(setAppBadge).toHaveBeenLastCalledWith(3);
  await vi.waitFor(() => expect(useInboxStore.getState().loaded).toBe(true));
  const three = icon.href;
  registry.set(countAtom, 12);
  await vi.waitFor(() => expect(icon.href).not.toBe(three));

  registry.set(countAtom, 0);
  await vi.waitFor(() => expect(icon.href).toBe(original));
  expect(setAppBadge).toHaveBeenLastCalledWith(0);
  stop();
  icon.remove();
  registry.dispose();
});
