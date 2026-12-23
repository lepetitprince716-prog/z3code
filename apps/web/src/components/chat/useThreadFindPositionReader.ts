import { useLayoutEffect } from "react";
import type { RunId } from "@t3tools/contracts";
import type { ToolCallVisibility } from "@t3tools/contracts/settings";
import type { TimelineEntry } from "../../session-logic";
import { workEntryHiddenByToolCallVisibility } from "@t3tools/client-runtime/work-log/presentation";
import {
  timelineRowFirstEntryId,
  timelineTurnFoldRunIdsByEntryId,
  workEntryFindText,
  type MessagesTimelineRow,
  type TimelineLatestRun,
} from "./MessagesTimeline.logic";
import type { ThreadFindPositionReader } from "./threadFind";
import { attachThreadFindTimeline } from "./threadFindStore";
import { readThreadFindPosition } from "./threadFindPosition";

/** Hands thread find how to read the find position of this timeline's viewport. */
export function useThreadFindPositionReader({
  threadKey,
  navigate,
  timelineViewportElement,
  findFoldRunIds,
  timelineEntries,
  latestRun,
  runningRunId,
  isWorking,
  runlessWorkActive,
  toolCallVisibility,
  rows,
  findSteps,
  contentInsetEndAdjustment,
}: {
  readonly threadKey: string;
  readonly navigate: () => void;
  readonly timelineViewportElement: HTMLDivElement | null;
  readonly findFoldRunIds: ReadonlyMap<string, RunId> | null;
  readonly timelineEntries: ReadonlyArray<TimelineEntry>;
  readonly latestRun: TimelineLatestRun | null;
  readonly runningRunId: RunId | null;
  readonly isWorking: boolean;
  readonly runlessWorkActive: boolean;
  readonly toolCallVisibility: ToolCallVisibility;
  readonly rows: MessagesTimelineRow[];
  readonly findSteps: boolean;
  readonly contentInsetEndAdjustment: number;
}) {
  // Layout effect so a find opened right after a thread switch reads this viewport.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- attaches the timeline viewport's position reader to the thread find registry
  useLayoutEffect(() => {
    if (!timelineViewportElement) return;
    const read: ThreadFindPositionReader = (query) => {
      const foldRunIds =
        findFoldRunIds ??
        timelineTurnFoldRunIdsByEntryId({
          timelineEntries,
          latestRun,
          runningRunId,
          isWorking,
          runlessWorkActive,
          toolCallVisibility,
        });
      const isSearched = (entry: TimelineEntry) =>
        entry.kind === "message" ||
        entry.kind === "proposed-plan" ||
        (findSteps &&
          entry.kind === "work" &&
          workEntryFindText(entry.entry, undefined) !== null &&
          !workEntryHiddenByToolCallVisibility(entry.entry, toolCallVisibility));
      return readThreadFindPosition(
        timelineViewportElement,
        query,
        (rowId) => {
          const rowIndex = rows.findIndex((row) => row.id === rowId);
          for (const row of rows.slice(Math.max(0, rowIndex))) {
            const first = timelineEntries.findIndex((entry) => {
              if (row.kind !== "turn-fold" && row.kind !== "attempt-fold")
                return entry.id === timelineRowFirstEntryId(row);
              if (entry.kind === "message" && entry.message.role !== "assistant") return false;
              return row.kind === "turn-fold"
                ? foldRunIds.get(entry.id) === row.runId
                : entry.attempt?.id === row.attemptId;
            });
            if (first >= 0) return timelineEntries.slice(first).find(isSearched)?.id;
          }
          return undefined;
        },
        contentInsetEndAdjustment,
      );
    };
    return attachThreadFindTimeline({ threadKey, readPosition: read, navigate });
  }, [
    contentInsetEndAdjustment,
    findFoldRunIds,
    findSteps,
    isWorking,
    navigate,
    threadKey,
    latestRun,
    rows,
    runlessWorkActive,
    runningRunId,
    timelineEntries,
    timelineViewportElement,
    toolCallVisibility,
  ]);
}
