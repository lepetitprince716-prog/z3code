import type { BrowserTaskSpace, EnvironmentId, ThreadId } from "@t3tools/contracts";
import { browserWaitsOnUser } from "@t3tools/client-runtime/state/thread-execution";
import { T, useGT, useMessages } from "gt-react";
import { AppWindowIcon, RefreshCwIcon } from "lucide-react";
import { useState, type ReactNode } from "react";

import { useQuietThreadProjection } from "../../state/entities";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { ThreadDetailsControl } from "./ThreadDetailsControl";
import { ThreadDetailsSection } from "./ThreadDetailsSection";
import {
  THREAD_DETAILS_PANEL_ICON_CLASS,
  THREAD_DETAILS_PANEL_LABEL_CLASS,
} from "./threadDetailsPanelStyles";

interface ThreadBrowserPanelProps {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}

/** The pages of the thread's ego lite task space. Nothing asks ego lite until the user does. */
export function ThreadBrowserPanel(props: ThreadBrowserPanelProps) {
  const gt = useGT();
  const [shownFor, setShownFor] = useState<string | null>(null);
  const thread = useQuietThreadProjection(props)?.projection;
  const lastRun = thread?.runs.at(-1);
  const held = thread && browserWaitsOnUser(thread.turnItems);
  const stopped = thread?.providerSessions.every((session) => session.status === "stopped");
  // A stale page list is no longer authoritative. Ask again rather than starting a CLI on each turn.
  const revision = `${lastRun?.id}:${lastRun?.status}:${held}:${stopped}`;
  return (
    <ThreadDetailsSection
      headingId="thread-details-browser-heading"
      title={gt({ context: "thread details section: the agent's ego lite pages" })`Browser`}
    >
      {shownFor === revision ? (
        <TaskSpacePages {...props} />
      ) : (
        <ThreadDetailsControl
          size="sm"
          variant="ghost"
          part="row"
          onClick={() => setShownFor(revision)}
        >
          <AppWindowIcon aria-hidden className={THREAD_DETAILS_PANEL_ICON_CLASS} />
          <span className={THREAD_DETAILS_PANEL_LABEL_CLASS}>
            <T>Show pages in ego lite</T>
          </span>
        </ThreadDetailsControl>
      )}
    </ThreadDetailsSection>
  );
}

function spaceStatus(space: BrowserTaskSpace): ReactNode {
  switch (space._tag) {
    case "None":
      return <T>No task space in ego lite.</T>;
    case "NotRunning":
      return <T>ego lite is not running.</T>;
    case "WithUser":
      return <T>With you in ego lite. Its pages show once the agent takes it back.</T>;
    case "Finished":
      return <T>Finished. The pages left in ego lite are yours.</T>;
    case "WithAgent":
      return <T>No pages open.</T>;
  }
}

function TaskSpacePages(props: ThreadBrowserPanelProps) {
  const gt = useGT();
  const query = useEnvironmentQuery(
    serverEnvironment.browserTaskSpace({
      environmentId: props.environmentId,
      input: { threadId: props.threadId },
    }),
    useMessages(),
  );
  const space = query.data;
  const pages = space?._tag === "WithAgent" ? space.pages : [];
  return (
    <div className="flex flex-col gap-0.5">
      {pages.length > 0 ? (
        <ul className="m-0 list-none p-0">
          {pages.map((page, index) => (
            // oxlint-disable-next-line react/no-array-index-key -- two pages can share an address, and the list is read once
            <li key={index} className="flex min-w-0 flex-col gap-0.5 px-2.5 py-1.5">
              <span className="truncate text-sm font-medium leading-4 text-foreground/85">
                {page.title || page.url}
              </span>
              <span className="truncate text-2xs leading-4 text-muted-foreground select-text">
                {page.url}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p
          className="m-0 px-2.5 py-1.5 text-xs text-muted-foreground"
          role={query.error === null ? "status" : "alert"}
        >
          {query.error ?? (space === null ? <T>Reading ego lite…</T> : spaceStatus(space))}
        </p>
      )}
      <ThreadDetailsControl
        size="sm"
        variant="ghost"
        part="row"
        tone="muted"
        disabled={query.isPending}
        aria-label={gt`Read the pages from ego lite again`}
        onClick={() => query.refresh()}
      >
        <RefreshCwIcon aria-hidden className={THREAD_DETAILS_PANEL_ICON_CLASS} />
        <span className={THREAD_DETAILS_PANEL_LABEL_CLASS}>
          <T context="verb, reads the browser pages again">Refresh</T>
        </span>
      </ThreadDetailsControl>
    </div>
  );
}
