import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { useMatches } from "@tanstack/react-router";
import { useState } from "react";

import {
  getAppModalReturnThreadTarget,
  isAppModalPage,
} from "../components/sidebar/mainAppLocation";
import { usePageHeldUnderList } from "../components/sidebar/pageUnderList";
import type { ThreadRouteTarget } from "../threadRoutes";
import { useThreadRouteTarget } from "./useThreadRouteTarget";

function threadRouteTargetKey(target: ThreadRouteTarget | null) {
  if (!target) return null;
  return target.kind === "server" ? scopedThreadKey(target.threadRef) : target.draftId;
}

/**
 * Settings and Usage render over the thread that opened them; that thread stays the shown one. So
 * does the thread a phone goes back from, until the list has slid over it.
 */
export function useShownThreadRouteTarget() {
  const routeTarget = useThreadRouteTarget();
  // Read matches, not location, so this agrees with the params useThreadRouteTarget reads.
  const modalOpen = useMatches({
    select: (matches) => matches.some((match) => isAppModalPage(match.pathname)),
  });
  const heldUnderList = usePageHeldUnderList();
  const [backgroundTarget, setBackgroundTarget] = useState(() =>
    modalOpen ? getAppModalReturnThreadTarget() : routeTarget,
  );
  const moved = threadRouteTargetKey(backgroundTarget) !== threadRouteTargetKey(routeTarget);
  if (moved && !modalOpen && !heldUnderList) setBackgroundTarget(routeTarget);
  const background = modalOpen || (moved && heldUnderList && backgroundTarget !== null);
  return { shownTarget: background ? backgroundTarget : routeTarget, background, modalOpen };
}
