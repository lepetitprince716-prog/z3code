import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  type LinkedThreadTarget,
  resolveLinkedThreadOpen,
} from "@t3tools/client-runtime/linked-thread";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";

import { buildThreadRouteParams } from "../threadRoutes";
import { useEnvironment } from "./environments";

export function useLinkedThreadOpener(
  panelRef: ScopedThreadRef,
  thread: LinkedThreadTarget | undefined,
) {
  const navigate = useNavigate();
  const own = useEnvironment(thread?.environmentId ?? null);
  if (
    thread === undefined ||
    resolveLinkedThreadOpen({
      environmentId: thread.environmentId,
      viaEnvironmentId: panelRef.environmentId,
      saved: own !== null,
    }) === "unavailable"
  )
    return null;
  return {
    open: () => {
      void navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(scopeThreadRef(thread.environmentId, thread.threadId)),
      });
    },
  };
}
