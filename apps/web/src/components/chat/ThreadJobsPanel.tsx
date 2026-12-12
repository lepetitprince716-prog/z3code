import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, Job, ThreadId } from "@t3tools/contracts";
import { T, useGT, useMessages, Var } from "gt-react";
import { SquareIcon, TerminalSquareIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { m } from "~/i18n/messages";
import { cn } from "../../lib/utils";
import { useQuietThreadShell } from "../../state/entities";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Spinner } from "../ui/spinner";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { ThreadDetailsControl } from "./ThreadDetailsControl";
import { ThreadDetailsSection } from "./ThreadDetailsSection";
import { THREAD_DETAILS_PANEL_ICON_CLASS } from "./threadDetailsPanelStyles";

interface ThreadJobsPanelProps {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}

function JobStatus({ job }: { readonly job: Job }) {
  if (job.state === "running") {
    return (
      <T context="a job's state, with its process id">
        Running · pid <Var>{job.pid}</Var>
      </T>
    );
  }
  if (job.state === "lost") return <T>Ended without an exit code</T>;
  if (job.exitCode === null) return <T>Stopped</T>;
  return (
    <T>
      Exited with code <Var>{job.exitCode}</Var>
    </T>
  );
}

/** Long commands the thread's agent started with job_start. Hidden while it has none. */
export function ThreadJobsPanel(props: ThreadJobsPanelProps) {
  const gt = useGT();
  const query = useEnvironmentQuery(
    serverEnvironment.threadJobs({
      environmentId: props.environmentId,
      input: { threadId: props.threadId },
    }),
    useMessages(),
  );
  const shell = useQuietThreadShell(scopeThreadRef(props.environmentId, props.threadId));
  const turn = `${shell?.latestRun?.runId}:${shell?.latestRun?.status}`;
  const { refresh } = query;
  const readAtTurn = useRef(turn);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- jobs live on the server; a job starts in a turn and its exit starts the next one, so each turn change reads them again
  useEffect(() => {
    if (readAtTurn.current === turn) return;
    readAtTurn.current = turn;
    refresh();
  }, [turn, refresh]);
  const canStop = useAtomValue(serverEnvironment.stopJob.permissionAtom(props.environmentId));
  const stopJob = useAtomCommand(serverEnvironment.stopJob, { label: "thread job stop" });
  const [stopping, setStopping] = useState<string | null>(null);

  const jobs = query.data ?? [];
  if (jobs.length === 0) return null;

  const stop = async (job: Job) => {
    if (stopping !== null) return;
    setStopping(job.id);
    const result = await stopJob({
      environmentId: props.environmentId,
      input: { threadId: props.threadId, jobId: job.id },
    });
    setStopping(null);
    refresh();
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      const error = squashAtomCommandFailure(result);
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Could not stop the job`,
          description: thrownErrorMessage(error, m) ?? String(error),
        }),
      );
    }
  };

  return (
    <ThreadDetailsSection
      headingId="thread-details-jobs-heading"
      title={gt({ context: "thread details section: long commands the agent started" })`Jobs`}
    >
      <ul className="m-0 list-none p-0">
        {jobs.map((job) => {
          const stoppable = canStop && job.state === "running";
          return (
            <li key={job.id} className="group relative flex items-start gap-2 px-2.5 py-1.5">
              <TerminalSquareIcon aria-hidden className={THREAD_DETAILS_PANEL_ICON_CLASS} />
              <span className={cn("flex min-w-0 flex-1 flex-col gap-0.5", stoppable && "pe-6")}>
                <span className="truncate font-mono text-xs leading-4 text-foreground/85">
                  {job.command}
                </span>
                <span className="truncate text-2xs leading-4 text-muted-foreground">
                  <JobStatus job={job} />
                </span>
                <span className="truncate text-2xs leading-4 text-muted-foreground select-text">
                  {job.logFile}
                </span>
              </span>
              {stoppable ? (
                <div className="absolute right-1 top-1.5">
                  <SharedTooltipTrigger
                    render={
                      <ThreadDetailsControl
                        size="icon-xs"
                        variant="ghost"
                        part="icon"
                        tone="destructive"
                        aria-label={gt`Stop job ${{ command: job.command }}`}
                        disabled={stopping !== null}
                        onClick={() => void stop(job)}
                      />
                    }
                    label={<T>Stop job</T>}
                    side="left"
                  >
                    {stopping === job.id ? (
                      <Spinner aria-hidden size="xs" />
                    ) : (
                      <SquareIcon aria-hidden className="size-3 fill-current" />
                    )}
                  </SharedTooltipTrigger>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </ThreadDetailsSection>
  );
}
