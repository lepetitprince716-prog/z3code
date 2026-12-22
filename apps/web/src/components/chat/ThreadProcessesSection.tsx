import { useAtomValue } from "@effect/atom-react";
import { isAtomCommandInterrupted } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, SessionProcess, ThreadId } from "@t3tools/contracts";
import { formatBytes } from "@t3tools/shared/formatBytes";
import { part, plural, T, useGT } from "gt-react";
import { CpuIcon, RefreshCwIcon, SquareIcon } from "lucide-react";
import { useState } from "react";

import { orchestrationEnvironment } from "../../state/orchestration";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { ThreadDetailsControl } from "./ThreadDetailsControl";
import { ThreadDetailsSection } from "./ThreadDetailsSection";
import { THREAD_DETAILS_PANEL_ICON_CLASS } from "./threadDetailsPanelStyles";
import { DisclosureChevron } from "./WorkLog";

export function ThreadProcessesSection({
  environmentId,
  threadId,
}: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}) {
  const gt = useGT();
  const [expanded, setExpanded] = useState(false);
  const [stopping, setStopping] = useState<number | null>(null);
  const canStop = useAtomValue(serverEnvironment.stopThreadProcess.permissionAtom(environmentId));
  const stop = useAtomCommand(serverEnvironment.stopThreadProcess, {
    label: "stop session process",
  });
  const query = useEnvironmentQuery(
    orchestrationEnvironment.threadProcesses({ environmentId, input: { threadId } }),
  );
  const usage = query.data;
  // A hibernated session runs nothing, and the thread says so by being idle.
  if (!usage || !usage.processCount) return null;

  const state =
    usage.state === "active" ? gt`Active` : usage.state === "warm" ? gt`Warm` : gt`Hibernated`;
  const count = usage.processCount;
  const summary =
    usage.residentBytes === null
      ? gt`${plural(
          { count },
          {
            one: part`${{ count }} process`,
            other: part`${{ count }} processes`,
          },
        )}`
      : formatBytes(usage.residentBytes);
  const listed = expanded && usage.processes.length > 0;
  const stopProcess = async ({ pid, startTime }: SessionProcess) => {
    if (stopping !== null) return;
    setStopping(pid);
    const result = await stop({ environmentId, input: { threadId, pid, startTime } });
    setStopping(null);
    query.refresh();
    if (result._tag === "Failure") {
      if (!isAtomCommandInterrupted(result)) {
        toastManager.add(
          stackedThreadToast({ type: "error", title: gt`Could not stop the process` }),
        );
      }
    } else if (!result.value) {
      toastManager.add(
        stackedThreadToast({
          type: "info",
          title: gt`This process no longer belongs to the agent.`,
        }),
      );
    }
  };

  return (
    <ThreadDetailsSection
      headingId="thread-details-processes-heading"
      title={gt`Agent processes`}
      showHeading={false}
    >
      <div className="flex items-center">
        <ThreadDetailsControl
          variant="ghost"
          size="xs"
          part="primary"
          disabled={!usage.processes.length}
          aria-expanded={listed}
          onClick={() => setExpanded(!expanded)}
        >
          <CpuIcon aria-hidden className={THREAD_DETAILS_PANEL_ICON_CLASS} />
          <span className="min-w-0 truncate">
            <T>Agent processes</T>
          </span>
          {usage.processes.length > 0 ? <DisclosureChevron expanded={listed} /> : null}
          <span className="ms-auto shrink-0 text-xs text-secondary-label tabular-nums">
            {state} · {summary}
          </span>
        </ThreadDetailsControl>
        {listed ? (
          <ThreadDetailsControl
            aria-label={gt`Refresh process list`}
            size="icon-xs"
            variant="ghost"
            part="icon"
            disabled={query.isPending}
            onClick={query.refresh}
          >
            <RefreshCwIcon aria-hidden className="size-3.5" />
          </ThreadDetailsControl>
        ) : null}
      </div>
      {listed ? (
        <ul className="m-0 max-h-56 list-none overflow-y-auto p-0">
          {usage.processes.map((process) => (
            <li
              key={process.pid}
              className="flex min-h-7 items-center gap-2 ps-9 pe-1 text-xs tabular-nums"
            >
              <span className="min-w-0 flex-1 truncate select-text">{process.name}</span>
              <span className="text-secondary-label select-text">{process.pid}</span>
              {process.residentBytes === null ? null : (
                <span className="text-muted-foreground">{formatBytes(process.residentBytes)}</span>
              )}
              {canStop && process.canStop ? (
                <ThreadDetailsControl
                  part="icon"
                  size="icon-xs"
                  variant="ghost"
                  tone="destructive"
                  aria-label={gt`Stop ${{ name: process.name }} (pid ${{ pid: process.pid }})`}
                  disabled={stopping !== null}
                  onClick={() => void stopProcess(process)}
                >
                  <SquareIcon aria-hidden className="size-3 fill-current" />
                </ThreadDetailsControl>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </ThreadDetailsSection>
  );
}
