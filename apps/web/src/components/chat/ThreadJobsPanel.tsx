import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  AuthTerminalReadScope,
  type EnvironmentId,
  type Job,
  type ThreadId,
} from "@t3tools/contracts";
import { T, useGT, useMessages, Var } from "gt-react";
import { SquareIcon, TerminalSquareIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { m } from "~/i18n/messages";
import { cn } from "../../lib/utils";
import { useQuietThreadShell } from "../../state/entities";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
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

function showLastLine(node: HTMLPreElement | null) {
  if (node) node.scrollTop = node.scrollHeight;
}

function JobLogDialog({
  environmentId,
  job,
  close,
}: {
  readonly environmentId: EnvironmentId;
  readonly job: Job;
  readonly close: () => void;
}) {
  const query = useEnvironmentQuery(
    serverEnvironment.jobLog({ environmentId, input: { threadId: job.threadId, jobId: job.id } }),
    useMessages(),
  );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogPopup className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>
            <T>Job log</T>
          </DialogTitle>
          <DialogDescription>
            <span className="font-mono break-all select-text">{job.logFile}</span>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <code className="mb-3 block max-h-24 overflow-auto text-xs break-all whitespace-pre-wrap select-text">
            {job.command}
          </code>
          {query.error ? (
            <p role="alert" className="text-sm text-destructive">
              {query.error}
            </p>
          ) : null}
          {query.data ? (
            <pre
              key={query.dataUpdatedAt}
              ref={showLastLine}
              className="max-h-[50dvh] overflow-auto rounded-md bg-muted p-3 font-mono text-xs break-words whitespace-pre-wrap select-text"
            >
              {query.data.text || <T>No output yet.</T>}
            </pre>
          ) : query.isPending ? (
            <Spinner />
          ) : null}
        </DialogPanel>
        <DialogFooter>
          {query.data?.truncated ? (
            <span className="me-auto self-center text-xs text-muted-foreground">
              <T>Showing the last 64 KiB.</T>
            </span>
          ) : null}
          <Button variant="outline" disabled={query.isPending} onClick={query.refresh}>
            <T>Refresh</T>
          </Button>
          <Button onClick={close}>
            <T>Close</T>
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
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
  const canReadLog = useEnvironmentScope(props.environmentId, AuthTerminalReadScope);
  const [logId, setLogId] = useState<Job["id"] | null>(null);

  const jobs = query.data ?? [];
  const viewedJob = canReadLog ? jobs.find((job) => job.id === logId) : undefined;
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
                {canReadLog ? (
                  <span className="-ms-2">
                    <Button variant="link" size="xs" onClick={() => setLogId(job.id)}>
                      <T>View log</T>
                    </Button>
                  </span>
                ) : null}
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
      {viewedJob ? (
        <JobLogDialog
          environmentId={props.environmentId}
          job={viewedJob}
          close={() => setLogId(null)}
        />
      ) : null}
    </ThreadDetailsSection>
  );
}
