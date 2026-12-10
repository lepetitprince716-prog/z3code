import type { RunId, ScopedThreadRef } from "@t3tools/contracts";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { useEffect, useRef } from "react";
import { selectActiveRightPanelSurface, useRightPanelStore } from "../rightPanelStore";
import {
  observeProactivePanelUserChoice,
  resolveProactiveSubagentsOfferRevision,
  shouldOpenProactiveSubagents,
} from "../components/ChatView.logic";

/**
 * Opens the right panel on its own when there is something new to look at:
 * subagents. A panel the user opened or closed since wins; see
 * observeProactivePanelUserChoice.
 */
export function useProactivePanels(input: {
  // Null for drafts and while the thread is unavailable.
  readonly threadRef: ScopedThreadRef | null;
  readonly enabled: boolean;
  readonly settingsHydrated: boolean;
  readonly threadDetailLoading: boolean;
  readonly runningTurnId: RunId | null;
  readonly subagentsKey: string | null;
  readonly activeSubagentsKey: string | null;
}) {
  const {
    threadRef,
    enabled: proactivePanelsEnabledSetting,
    settingsHydrated: clientSettingsHydrated,
    threadDetailLoading,
    runningTurnId: activeRunningTurnId,
    subagentsKey: proactiveSubagentsKey,
    activeSubagentsKey: proactiveActiveSubagentsKey,
  } = input;
  const proactivePanelObservationRef = useRef<ReturnType<
    typeof observeProactivePanelUserChoice
  > | null>(null);
  const threadKey = threadRef ? scopedThreadKey(threadRef) : null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- opens proactive surfaces in the right panel store as runs and subagents change
  useEffect(() => {
    if (threadKey === null || threadRef === null) {
      proactivePanelObservationRef.current = null;
      return;
    }
    const panels = useRightPanelStore.getState();
    const observation = observeProactivePanelUserChoice(proactivePanelObservationRef.current, {
      threadKey: threadKey,
      runningTurnId: activeRunningTurnId,
      userActionRevision: panels.getUserActionRevision(threadRef),
    });
    proactivePanelObservationRef.current = observation;
    const { subagentsKey: previousSubagentsKey, userActionRevision } = observation;
    const openSurface = selectActiveRightPanelSurface(panels.byThreadKey, threadRef);
    if (!clientSettingsHydrated) return;

    const proactivePanelsEnabled = proactivePanelsEnabledSetting;
    const eligibleSubagents =
      proactivePanelsEnabled &&
      shouldOpenProactiveSubagents(previousSubagentsKey, proactiveSubagentsKey);
    // Defer subagents while thread detail loads, so transient shell keys cannot preempt projection ids.
    const shouldDeferSubagents = proactivePanelsEnabled && threadDetailLoading;
    proactivePanelObservationRef.current = {
      ...observation,
      subagentsKey: shouldDeferSubagents ? previousSubagentsKey : proactiveSubagentsKey,
    };
    if (eligibleSubagents && proactiveSubagentsKey !== null && !shouldDeferSubagents) {
      // A newly spawned active subagent reopens a closed panel mid-turn without stealing focus from an open tab.
      const subagentsOfferRevision = resolveProactiveSubagentsOfferRevision({
        previousSubagentsKey,
        nextSubagentsKey: proactiveSubagentsKey,
        activeSubagentsKey: proactiveActiveSubagentsKey,
        panelIsOpen: openSurface !== null,
        observedUserActionRevision: userActionRevision,
        currentUserActionRevision: panels.getUserActionRevision(threadRef),
      });
      panels.openProactive(
        threadRef,
        { kind: "subagents", key: proactiveSubagentsKey },
        subagentsOfferRevision,
      );
    }
  }, [
    activeRunningTurnId,
    clientSettingsHydrated,
    proactivePanelsEnabledSetting,
    proactiveActiveSubagentsKey,
    proactiveSubagentsKey,
    threadDetailLoading,
    threadKey,
    threadRef,
  ]);
}
