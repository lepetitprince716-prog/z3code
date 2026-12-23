import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type {
  BeadsTask,
  EnvironmentId,
  ModelSelection,
  ProjectId,
  ProviderInstanceId,
  ServerConfig,
  TaskAssignmentSummary,
} from "@t3tools/contracts";
import { Atom } from "effect/reactivity";
import { createModelSelection } from "@t3tools/shared/model";
import { Link, useNavigate } from "@tanstack/react-router";
import { T, useGT, useMessages } from "gt-react";
import { ChevronRightIcon } from "lucide-react";
import { useContext, useState, type ReactNode } from "react";
import { create } from "zustand";

import { useHandleNewThread } from "../../hooks/useHandleNewThread";
import { useEnvironmentSettings } from "../../hooks/useSettings";
import { getCustomModelOptionsByInstance } from "../../modelSelection";
import { providerInstanceEntriesFor } from "../../providerInstances";
import { useProjects } from "../../state/entities";
import { useEnvironment } from "../../state/environments";
import { useEnvironmentQuery, useEnvironmentQueryData } from "../../state/query";
import { EMPTY_SERVER_PROVIDERS, serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { buildThreadRouteParams } from "../../threadRoutes";
import { ProviderModelPicker } from "../chat/ProviderModelPicker";
import { scheduledTaskDefaultModel } from "../settings/scheduledTasksSettings.logic";
import { Button } from "../ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import { Dialog, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "../ui/dialog";
import { Empty, EmptyContent, EmptyHeader, EmptyTitle } from "../ui/empty";
import { RefreshIcon } from "../ui/refresh-icon";
import { Skeleton } from "../ui/skeleton";
import { toastManager } from "../ui/toast";
import { ReconnectButton, WorkstationAwayReason } from "../WorkstationReconnect";

interface TasksTarget {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
}

const useTasksDialog = create<{
  target: TasksTarget | null;
  lastRead?: TasksTarget & { waiting: number };
}>(() => ({ target: null }));

// The sidebar never starts bd. Only show what was waiting on the last board the user opened.
export function useWaitingTaskCount(target: TasksTarget | null) {
  return useTasksDialog(({ lastRead }) =>
    lastRead &&
    lastRead.environmentId === target?.environmentId &&
    lastRead.projectId === target.projectId
      ? lastRead.waiting
      : 0,
  );
}

export function openTasksDialog(target: TasksTarget) {
  useTasksDialog.setState({ target });
}

const NO_SERVER_CONFIG = Atom.make<ServerConfig | null>(null);

/**
 * The project the Tasks entry opens: the shown thread's, else the one a new thread would start
 * in. Null when its environment serves no tasks; whether the project has any is the panel's read.
 */
export function useTasksEntryTarget(): TasksTarget | null {
  const { activeThread, activeDraftThread, defaultProjectRef } = useHandleNewThread();
  const thread = activeThread ?? activeDraftThread;
  const target = thread
    ? { environmentId: thread.environmentId, projectId: thread.projectId }
    : defaultProjectRef;
  const config = useAtomValue(
    target ? serverEnvironment.configValueAtom(target.environmentId) : NO_SERVER_CONFIG,
  );
  return config?.environment.capabilities.tasks === true ? target : null;
}

export function TasksDialogHost() {
  const target = useTasksDialog((state) => state.target);
  return target ? <TasksDialog target={target} /> : null;
}

/** The last line of a task's notes: bd appends, so that is the latest. */
function latestNote(task: BeadsTask): string | null {
  const lines = (task.notes ?? "").split(/\r?\n/).filter((line) => line.trim() !== "");
  return lines.at(-1)?.trim() ?? null;
}

function TasksDialog({ target }: { readonly target: TasksTarget }) {
  const gt = useGT();
  const messages = useMessages();
  const registry = useContext(RegistryContext);
  const navigate = useNavigate();
  const { environmentId, projectId } = target;
  const project = useProjects().find(
    (candidate) => candidate.environmentId === environmentId && candidate.id === projectId,
  );
  const environment = useEnvironment(environmentId);
  // The refresh button reads past the server's cache; reopening the panel uses it.
  const [bypassCache, setBypassCache] = useState(false);
  const cachedAtom = serverEnvironment.tasksBoard({ environmentId, input: { projectId } });
  const refreshedAtom = serverEnvironment.tasksBoard({
    environmentId,
    input: { projectId, refresh: true },
  });
  const boardAtom = bypassCache ? refreshedAtom : cachedAtom;
  const cachedQuery = useEnvironmentQuery(cachedAtom);
  const refreshedQuery = useEnvironmentQuery(bypassCache ? refreshedAtom : null);
  const { isPending, error } = bypassCache ? refreshedQuery : cachedQuery;
  // What the panel already shows stays until a refresh has an answer of its own.
  const board = refreshedQuery.data ?? cachedQuery.data;
  const readError = error ?? (board === null ? cachedQuery.error : null);
  const closeTasksDialog = () =>
    useTasksDialog.setState({
      target: null,
      lastRead: { ...target, waiting: board?.enabled ? board.board.waiting.length : 0 },
    });
  const assignments =
    useEnvironmentQueryData(
      serverEnvironment.tasksAssignments({ environmentId, input: {} }),
    )?.assignments.filter((assignment) => assignment.projectId === projectId) ?? [];
  const canAssign = useAtomValue(serverEnvironment.assignTask.permissionAtom(environmentId));
  const canDefer = useAtomValue(serverEnvironment.deferStaleTasks.permissionAtom(environmentId));
  const assignTask = useAtomCommand(serverEnvironment.assignTask, { label: "task assign" });
  const deferStale = useAtomCommand(serverEnvironment.deferStaleTasks, {
    label: "task defer stale",
  });
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);
  const [selection, setSelection] = useState<ModelSelection | null>(null);

  const settings = useEnvironmentSettings(environmentId);
  const providers =
    useAtomValue(serverEnvironment.providersValueAtom(environmentId)) ?? EMPTY_SERVER_PROVIDERS;
  const instanceEntries = providerInstanceEntriesFor(providers, settings, projectId);
  const chosen = selection ?? scheduledTaskDefaultModel(settings, project ?? null, instanceEntries);
  const modelOptionsByInstance = getCustomModelOptionsByInstance(
    settings,
    providers,
    chosen?.instanceId ?? null,
    chosen?.model ?? null,
  );

  // The buttons stay focusable while a read runs, so a press from the keyboard keeps its place.
  const refresh = () => {
    if (isPending) return;
    if (!bypassCache) setBypassCache(true);
    else registry.refresh(boardAtom);
  };
  const reportFailure = (title: string, failure: unknown) =>
    toastManager.add({
      type: "error",
      title,
      description: thrownErrorMessage(failure, messages) ?? gt`Check the connection and try again.`,
    });

  const assign = async (task: BeadsTask) => {
    if (chosen === null || busyTaskId !== null) return;
    setBusyTaskId(task.id);
    const result = await assignTask({
      environmentId,
      input: { projectId, taskId: task.id, modelSelection: chosen },
    });
    setBusyTaskId(null);
    registry.refresh(boardAtom);
    if (result._tag === "Success") {
      closeTasksDialog();
      void navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(scopeThreadRef(environmentId, result.value.threadId)),
      });
    } else if (!isAtomCommandInterrupted(result)) {
      reportFailure(gt`Couldn't assign ${{ task: task.id }}`, squashAtomCommandFailure(result));
    }
  };

  const deferAll = async (tasks: ReadonlyArray<BeadsTask>) => {
    if (busyTaskId !== null) return;
    setBusyTaskId("stale");
    const result = await deferStale({
      environmentId,
      input: { projectId, taskIds: tasks.map((task) => task.id) },
    });
    setBusyTaskId(null);
    registry.refresh(boardAtom);
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      reportFailure(gt`Couldn't defer tasks`, squashAtomCommandFailure(result));
    }
  };

  const threadFor = (task: BeadsTask) =>
    assignments.find((assignment) => assignment.taskId === task.id);

  const waiting = board?.enabled ? board.board.waiting : [];
  const ready = board?.enabled ? board.board.ready : [];
  const stale = board?.enabled ? board.board.staleWaiting : [];

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) closeTasksDialog();
      }}
    >
      <DialogPopup className="sm:max-w-xl">
        <DialogHeader>
          <div className="flex min-h-8 items-center gap-2 pe-8">
            <DialogTitle className="-me-7">
              {project ? gt`Tasks in ${{ project: project.title }}` : gt`Tasks`}
            </DialogTitle>
            {board?.enabled === true || readError !== null ? (
              <Button
                variant="ghost-muted"
                size="icon-sm"
                aria-label={gt`Refresh tasks`}
                aria-disabled={isPending}
                onClick={refresh}
              >
                <RefreshIcon refreshing={isPending} />
              </Button>
            ) : null}
          </div>
        </DialogHeader>
        <DialogPanel>
          {readError !== null && board !== null ? (
            <div
              role="alert"
              className="flex items-center justify-between gap-3 pb-3 text-sm text-muted-foreground"
            >
              <span className="min-w-0 [overflow-wrap:anywhere]">
                {gt`Couldn't refresh the list, so it may be out of date. ${{ error: readError }}`}
              </span>
              <Button variant="ghost" size="sm" aria-disabled={isPending} onClick={refresh}>
                <T>Try again</T>
              </Button>
            </div>
          ) : null}
          {readError !== null &&
          board === null &&
          environment !== null &&
          environment.connection.phase !== "connected" ? (
            <TasksMessage
              title={gt`${{ environment: environment.label }} is not connected`}
              detail={<WorkstationAwayReason environment={environment} />}
              action={<ReconnectButton environment={environment} variant="outline" />}
            />
          ) : readError !== null && board === null ? (
            <TasksMessage
              title={gt`The tasks could not be read.`}
              detail={readError}
              action={
                <Button variant="outline" aria-disabled={isPending} onClick={refresh}>
                  <T>Try again</T>
                </Button>
              }
            />
          ) : board === null ? (
            <div role="status" className="flex flex-col gap-5 pt-1 pb-4">
              <span className="sr-only">{gt`Reading tasks…`}</span>
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-4 w-4/5" />
              <Skeleton className="h-4 w-3/5" />
              <Skeleton className="h-4 w-2/3" />
            </div>
          ) : !board.enabled ? (
            <TasksMessage
              title={gt`Connect a beads task list to hand its tasks to agents from here.`}
              action={
                <Button render={<Link to="/settings/tasks" onClick={closeTasksDialog} />}>
                  <T>Choose a task list</T>
                </Button>
              }
            />
          ) : waiting.length + ready.length + stale.length === 0 ? (
            <TasksMessage title={gt`Nothing waits for you, and no task is ready to hand out.`} />
          ) : (
            <div className="flex flex-col gap-6">
              {waiting.length > 0 ? (
                <TaskGroup title={gt`Waiting on you`} count={waiting.length} attention>
                  {waiting.map((task) => (
                    <TaskRow
                      key={task.id}
                      task={task}
                      detail={latestNote(task)}
                      action={
                        <OpenThreadLink
                          onOpen={closeTasksDialog}
                          environmentId={environmentId}
                          assignment={threadFor(task)}
                        />
                      }
                    />
                  ))}
                </TaskGroup>
              ) : null}
              {ready.length > 0 ? (
                <TaskGroup
                  title={gt`Ready to hand out`}
                  count={ready.length}
                  control={
                    <ProviderModelPicker
                      environmentId={environmentId}
                      activeInstanceId={
                        chosen?.instanceId ??
                        instanceEntries[0]?.instanceId ??
                        ("" as ProviderInstanceId)
                      }
                      model={chosen?.model ?? ""}
                      lockedProvider={null}
                      instanceEntries={instanceEntries}
                      modelOptionsByInstance={modelOptionsByInstance}
                      isComposerOwned={false}
                      disabled={!canAssign}
                      onInstanceModelChange={(instanceId, model) =>
                        setSelection(createModelSelection(instanceId, model))
                      }
                    />
                  }
                >
                  {ready.map((task) => (
                    <TaskRow
                      key={task.id}
                      task={task}
                      detail={firstLine(task.description)}
                      action={
                        <Button
                          variant="outline"
                          size="sm"
                          aria-label={gt`Hand out ${{ task: task.title }}`}
                          disabled={!canAssign || chosen === null || busyTaskId !== null}
                          onClick={() => void assign(task)}
                        >
                          {busyTaskId === task.id ? <T>Handing out…</T> : <T>Hand out</T>}
                        </Button>
                      }
                    />
                  ))}
                </TaskGroup>
              ) : null}
              {stale.length > 0 ? (
                <Collapsible>
                  <CollapsibleTrigger className="group flex min-h-8 items-center gap-1.5 rounded-md text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
                    {gt`Waiting for more than a week`}
                    <span className="tabular-nums">{stale.length}</span>
                    <ChevronRightIcon
                      aria-hidden
                      className="size-3.5 transition-transform duration-120 group-data-panel-open:rotate-90 motion-reduce:transition-none"
                    />
                  </CollapsibleTrigger>
                  <CollapsiblePanel>
                    <ul className="m-0 list-none p-0">
                      {stale.map((task) => (
                        <TaskRow key={task.id} task={task} detail={latestNote(task)} />
                      ))}
                    </ul>
                    <div className="pt-2">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={!canDefer || busyTaskId !== null}
                        onClick={() => void deferAll(stale)}
                      >
                        <T>Put off the ones nobody holds</T>
                      </Button>
                    </div>
                  </CollapsiblePanel>
                </Collapsible>
              ) : null}
            </div>
          )}
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}

function firstLine(text: string | undefined): string | null {
  return (
    text
      ?.split(/\r?\n/)
      .find((line) => line.trim() !== "")
      ?.trim() ?? null
  );
}

function TasksMessage({
  title,
  detail,
  action,
}: {
  readonly title: string;
  readonly detail?: ReactNode;
  readonly action?: ReactNode;
}) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>{title}</EmptyTitle>
        {detail === undefined ? null : (
          <p className="mt-1 text-sm [overflow-wrap:anywhere] text-muted-foreground">{detail}</p>
        )}
      </EmptyHeader>
      {action === undefined ? null : <EmptyContent>{action}</EmptyContent>}
    </Empty>
  );
}

function TaskGroup({
  title,
  count,
  attention = false,
  control,
  children,
}: {
  readonly title: string;
  readonly count: number;
  readonly attention?: boolean;
  readonly control?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <section>
      <div className="flex min-h-8 items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
          {attention ? <span aria-hidden className="size-1.5 rounded-full bg-attention" /> : null}
          {title}
          <span className="font-normal text-secondary-label tabular-nums">{count}</span>
        </h3>
        {control}
      </div>
      <ul className="m-0 list-none p-0">{children}</ul>
    </section>
  );
}

function TaskRow({
  task,
  detail,
  action,
}: {
  readonly task: BeadsTask;
  readonly detail: string | null;
  readonly action?: ReactNode;
}) {
  return (
    <li className="flex min-h-12 items-center gap-3 py-1.5">
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 text-sm text-foreground">{task.title}</p>
        <p className="flex min-w-0 gap-2 text-xs text-muted-foreground">
          <span className="shrink-0 text-secondary-label">{task.id}</span>
          {detail === null ? null : <span className="min-w-0 truncate">{detail}</span>}
        </p>
      </div>
      {action}
    </li>
  );
}

function OpenThreadLink({
  environmentId,
  assignment,
  onOpen,
}: {
  readonly environmentId: EnvironmentId;
  readonly assignment: TaskAssignmentSummary | undefined;
  readonly onOpen: () => void;
}) {
  if (assignment === undefined) return null;
  return (
    <Button
      variant="outline"
      size="sm"
      render={
        <Link
          to="/$environmentId/$threadId"
          params={buildThreadRouteParams(scopeThreadRef(environmentId, assignment.threadId))}
          onClick={onOpen}
        />
      }
    >
      <T>Open thread</T>
    </Button>
  );
}
