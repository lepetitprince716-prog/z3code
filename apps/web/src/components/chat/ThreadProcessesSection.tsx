import { useAtomValue } from "@effect/atom-react";
import { isAtomCommandInterrupted } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, SessionProcess, ThreadId } from "@t3tools/contracts";
import { formatBytes } from "@t3tools/shared/formatBytes";
import { part, plural, useGT } from "gt-react";
import { ChevronDownIcon, ChevronRightIcon, RefreshCwIcon, SquareIcon } from "lucide-react";
import { useState } from "react";

import { orchestrationEnvironment } from "../../state/orchestration";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { ThreadDetailsControl } from "./ThreadDetailsControl";
import { ThreadDetailsSection } from "./ThreadDetailsSection";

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
  if (!usage) return null;

  const state =
    usage.state === "active" ? gt`Active` : usage.state === "warm" ? gt`Warm` : gt`Hibernated`;
  const count = usage.processCount;
  const summary =
    count === null
      ? gt`Process data unavailable`
      : gt`${plural(
          { count },
          {
            one: part`${{ count }} process`,
            other: part`${{ count }} processes`,
          },
        )}`;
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
          title: gt`The process is no longer part of this session.`,
        }),
      );
    }
  };

  const refreshLabel = gt`Refresh process list`;
  return (
    <ThreadDetailsSection
      headingId="thread-details-processes-heading"
      title={gt`Agent session`}
      actions={
        <ThreadDetailsControl
          aria-label={refreshLabel}
          size="icon-xs"
          variant="ghost"
          part="icon"
          disabled={query.isPending}
          onClick={query.refresh}
        >
          <RefreshCwIcon aria-hidden className="size-3" />
        </ThreadDetailsControl>
      }
    >
      <ThreadDetailsControl
        variant="ghost"
        size="xs"
        part="row"
        multiline
        tone={usage.processes.length ? "default" : "muted"}
        disabled={!usage.processes.length}
        aria-expanded={expanded && usage.processes.length > 0}
        onClick={() => setExpanded(!expanded)}
      >
        <span className="min-w-0 flex-1 text-start whitespace-normal tabular-nums">
          {state} · {summary}
          {usage.residentBytes !== null ? " · " + formatBytes(usage.residentBytes) : null}
        </span>
        {usage.processes.length === 0 ? null : expanded ? (
          <ChevronDownIcon aria-hidden />
        ) : (
          <ChevronRightIcon aria-hidden />
        )}
      </ThreadDetailsControl>
      {expanded && usage.processes.length > 0 ? (
        <ul className="m-0 max-h-56 list-none overflow-y-auto p-0">
          {usage.processes.map((process) => (
            <li
              key={process.pid}
              className="flex min-h-7 items-center gap-2 ps-2.5 pe-1 text-2xs tabular-nums"
            >
              <span className="min-w-0 flex-1 truncate select-text">{process.name}</span>
              <span className="text-muted-foreground select-text">{process.pid}</span>
              <span>
                {process.residentBytes === null
                  ? gt`Unavailable`
                  : formatBytes(process.residentBytes)}
              </span>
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
