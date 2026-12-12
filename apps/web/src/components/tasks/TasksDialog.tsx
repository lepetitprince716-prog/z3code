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
import { ChevronRightIcon, ListTodoIcon } from "lucide-react";
import { useContext, useState, type ReactNode } from "react";
import { create } from "zustand";

import { useHandleNewThread } from "../../hooks/useHandleNewThread";
import { useEnvironmentSettings } from "../../hooks/useSettings";
import { getCustomModelOptionsByInstance } from "../../modelSelection";
import { providerInstanceEntriesFor } from "../../providerInstances";
import { useProjects } from "../../state/entities";
import { useEnvironmentQuery, useEnvironmentQueryData } from "../../state/query";
import { EMPTY_SERVER_PROVIDERS, serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { buildThreadRouteParams } from "../../threadRoutes";
import { ProviderModelPicker } from "../chat/ProviderModelPicker";
import { scheduledTaskDefaultModel } from "../settings/scheduledTasksSettings.logic";
import { Button } from "../ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import { Dialog, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "../ui/dialog";
import { RefreshIcon } from "../ui/refresh-icon";
import { toastManager } from "../ui/toast";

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
  // The refresh button reads past the server's cache; reopening the panel uses it.
  const [bypassCache, setBypassCache] = useState(false);
  const boardAtom = serverEnvironment.tasksBoard({
    environmentId,
    input: bypassCache ? { projectId, refresh: true } : { projectId },
  });
  const boardQuery = useEnvironmentQuery(boardAtom);
  const board = boardQuery.data;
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

  const refresh = () => {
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
      reportFailure(gt`Could not assign ${{ task: task.id }}`, squashAtomCommandFailure(result));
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
      reportFailure(gt`Could not defer tasks`, squashAtomCommandFailure(result));
    }
  };

  const threadFor = (task: BeadsTask) =>
    assignments.find((assignment) => assignment.taskId === task.id);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) closeTasksDialog();
      }}
    >
      <DialogPopup className="sm:max-w-xl">
        <DialogHeader>
          <div className="flex items-center gap-2 pe-8">
            <ListTodoIcon className="size-4 shrink-0" />
            <DialogTitle>
              {project ? gt`Tasks in ${{ project: project.title }}` : gt`Tasks`}
            </DialogTitle>
            <Button
              variant="ghost"
              size="icon-xs"
              className="ms-auto"
              aria-label={gt`Refresh tasks`}
              disabled={boardQuery.isPending}
              onClick={refresh}
            >
              <RefreshIcon refreshing={boardQuery.isPending} />
            </Button>
          </div>
        </DialogHeader>
        <DialogPanel>
          {boardQuery.error !== null ? (
            <p className="text-sm text-destructive-foreground">{boardQuery.error}</p>
          ) : board === null ? (
            <p className="text-sm text-muted-foreground">
              <T>Reading tasks…</T>
            </p>
          ) : !board.enabled ? (
            <p className="text-sm text-muted-foreground">
              <T>
                This project has no tasks. Add a beads database to it, or choose a task directory in{" "}
                <Link to="/settings/tasks" className="underline" onClick={closeTasksDialog}>
                  Settings
                </Link>
                .
              </T>
            </p>
          ) : (
            <div className="flex flex-col gap-3">
              {board.board.waiting.length > 0 ? (
                <TaskGroup title={gt`Waiting on you`} defaultOpen>
                  {board.board.waiting.map((task) => (
                    <TaskRow
                      key={task.id}
                      task={task}
                      note={latestNote(task)}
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
              {board.board.staleWaiting.length > 0 ? (
                <TaskGroup title={gt`Unchanged for a week`}>
                  <div className="flex justify-end">
                    <Button
                      variant="outline"
                      size="xs"
                      disabled={!canDefer || busyTaskId !== null}
                      onClick={() => void deferAll(board.board.staleWaiting)}
                    >
                      <T>Defer the ones nobody holds</T>
                    </Button>
                  </div>
                  {board.board.staleWaiting.map((task) => (
                    <TaskRow key={task.id} task={task} note={latestNote(task)} />
                  ))}
                </TaskGroup>
              ) : null}
              <TaskGroup title={gt`Ready to assign`}>
                {board.board.ready.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    <T>No task is ready.</T>
                  </p>
                ) : (
                  <>
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <T>Assign to</T>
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
                    </div>
                    {board.board.ready.map((task) => (
                      <TaskRow
                        key={task.id}
                        task={task}
                        note={null}
                        action={
                          <Button
                            variant="outline"
                            size="xs"
                            disabled={!canAssign || chosen === null || busyTaskId !== null}
                            onClick={() => void assign(task)}
                          >
                            {busyTaskId === task.id ? <T>Assigning…</T> : <T>Assign</T>}
                          </Button>
                        }
                      />
                    ))}
                  </>
                )}
              </TaskGroup>
            </div>
          )}
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}

function TaskGroup({
  title,
  defaultOpen = false,
  children,
}: {
  readonly title: string;
  readonly defaultOpen?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <Collapsible defaultOpen={defaultOpen}>
      <CollapsibleTrigger className="group/task-group flex w-full items-center gap-1 text-sm font-medium">
        <ChevronRightIcon className="size-3.5 transition-transform group-data-panel-open/task-group:rotate-90 motion-reduce:transition-none" />
        {title}
      </CollapsibleTrigger>
      <CollapsiblePanel>
        <div className="flex flex-col gap-2 pt-2">{children}</div>
      </CollapsiblePanel>
    </Collapsible>
  );
}

function TaskRow({
  task,
  note,
  action,
}: {
  readonly task: BeadsTask;
  readonly note: string | null;
  readonly action?: ReactNode;
}) {
  return (
    <div className="flex items-start gap-3">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm">
          <span className="text-muted-foreground">{task.id}</span> {task.title}
        </p>
        {note !== null ? <p className="truncate text-xs text-muted-foreground">{note}</p> : null}
      </div>
      {action}
    </div>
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
      variant="ghost"
      size="xs"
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
