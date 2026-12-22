import type { AtomRegistry } from "effect/reactivity";

import { waitingThreadCountAtom } from "../sidebar/waitingThreads";
import { loadInbox } from "./inboxStore";
import { setWaitingBadge } from "./waitingBadge";

/** Keeps the tab icon and the installed app's badge in step with the count in the sidebar. */
export function startWaitingSignal(registry: AtomRegistry.AtomRegistry): () => void {
  return registry.subscribe(
    waitingThreadCountAtom,
    (count) => {
      void setWaitingBadge(count);
      if (count > 0) void loadInbox();
    },
    { immediate: true },
  );
}
