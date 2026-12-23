import type { TimestampFormat } from "@t3tools/contracts/settings";
import { T, Var, useGT } from "gt-react";
import { Fragment, useEffect, useEffectEvent, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";

import { formatDateTimeTimestamp } from "../../timestampFormat";
import { toastManager } from "../ui/toast";
import type { MessagesTimelineRow } from "./MessagesTimeline.logic";
import { TimelineEvent } from "./TimelineEvent";

export interface TimelinePrintHistory {
  readonly hasMoreHistory: boolean;
  /** Rows that follow turns which are not loaded. */
  readonly rowsAfterGap: ReadonlyMap<string | null, unknown>;
  /** Loads every turn; false when one could not be loaded. */
  readonly onLoadAll: () => Promise<boolean>;
}

/**
 * The conversation on paper. The list mounts only the rows around the screen, so this holds every
 * loaded row while the browser takes a print. A browser waits for no request before it prints, so
 * the copy says which turns are not loaded, and offers to load them and print again.
 */
export function TimelinePrintCopy({
  heading,
  rows,
  renderRow,
  history,
  timestampFormat,
}: {
  readonly heading: ReactNode;
  readonly rows: ReadonlyArray<MessagesTimelineRow>;
  readonly renderRow: (row: MessagesTimelineRow) => ReactNode;
  readonly history: TimelinePrintHistory;
  readonly timestampFormat: TimestampFormat;
}) {
  const gt = useGT();
  const [printing, setPrinting] = useState(false);
  const offerTheRest = () => {
    const id = toastManager.add({
      type: "info",
      title: gt`Some turns were not printed`,
      description: gt`They were not loaded yet.`,
      actionProps: { children: gt`Print all turns`, onClick: () => void loadAllAndPrint() },
    });
    const loadAllAndPrint = async () => {
      toastManager.update(id, {
        type: "loading",
        title: gt`Loading the whole conversation…`,
        description: undefined,
        actionProps: undefined,
        timeout: 0,
      });
      const loaded = await history.onLoadAll();
      toastManager.close(id);
      if (loaded) window.print();
      else toastManager.add({ type: "error", title: gt`Couldn't load the whole conversation.` });
    };
  };
  const finishPrint = useEffectEvent(() => {
    setPrinting(false);
    if (history.hasMoreHistory || history.rowsAfterGap.size > 0) offerTheRest();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to the browser's print events
  useEffect(() => {
    // The page is printed as it stands when this listener returns.
    const startPrint = () => flushSync(() => setPrinting(true));
    const endPrint = () => finishPrint();
    window.addEventListener("beforeprint", startPrint);
    window.addEventListener("afterprint", endPrint);
    return () => {
      window.removeEventListener("beforeprint", startPrint);
      window.removeEventListener("afterprint", endPrint);
    };
  }, []);
  if (!printing) return null;
  const start = rows.find((row) => row.createdAt !== null)?.createdAt;
  return (
    <div className="timeline-print-copy hidden">
      {heading}
      {history.hasMoreHistory && start ? (
        <TimelineEvent
          label={
            <T>
              Turns before <Var>{formatDateTimeTimestamp(start, timestampFormat)}</Var> were not
              printed.
            </T>
          }
        />
      ) : null}
      {rows.map((row) => (
        <Fragment key={row.id}>
          {history.rowsAfterGap.has(row.id) ? (
            <TimelineEvent label={gt`Some turns here were not printed.`} />
          ) : null}
          {renderRow(row)}
        </Fragment>
      ))}
    </div>
  );
}
