import { useAtomValue } from "@effect/atom-react";
import { serverFailureText, thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { ThreadDetailsControl } from "./ThreadDetailsControl";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT, useMessages, Var } from "gt-react";
import type { MessageResolver } from "~/i18n/messages";
import {
  CalendarClockIcon,
  CircleAlertIcon,
  EllipsisIcon,
  EyeIcon,
  PencilIcon,
  PlayIcon,
  Settings2Icon,
} from "lucide-react";
import { useState } from "react";
import {
  AuthOrchestrationOperateScope,
  type EnvironmentId,
  type ScheduledTask,
  type ThreadId,
} from "@t3tools/contracts";
import type { TimestampFormat } from "@t3tools/contracts/settings";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";

import { ThreadDetailsSection } from "./ThreadDetailsSection";
import { useClientSettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { ScheduledRelativeLabel } from "../settings/ScheduledRelativeLabel";
import { lastRunFailure, scheduleLabel } from "../settings/scheduledTasksSettings.logic";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";

import { readEnvironmentScope } from "../../state/session";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { Switch } from "../ui/switch";
import { stackedThreadToast, toastManager } from "../ui/toast";
import {
  THREAD_DETAILS_PANEL_ICON_CLASS,
  THREAD_DETAILS_PANEL_ROW_CONTENT_CLASS,
} from "./threadDetailsPanelStyles";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

function taskScheduleLine(
  task: ScheduledTask,
  timestampFormat: TimestampFormat,
  timeZone: string | undefined,
  resolve: MessageResolver,
) {
  return (
    <>
      {/* The schedule repeats all year, so it names the zone and not today's offset. */}
      {scheduleLabel(task.schedule, timestampFormat, timeZone, null, resolve)}
      {task.lastRunStatus === "running" ? (
        <>
          {" · "}
          <T context="scheduled task run status">Running</T>
        </>
      ) : task.enabled && task.nextRunAt !== null ? (
        <>
          {" · "}
          <T>
            next <ScheduledRelativeLabel value={task.nextRunAt} />
          </T>
        </>
      ) : task.enabled ? (
        ""
      ) : (
        <>
          {" · "}
          <T context="scheduled task state">paused</T>
        </>
      )}
    </>
  );
}

export function ThreadAutomationsPanel(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}) {
  const canOperate = useAtomValue(
    serverEnvironment.runScheduledTaskNow.permissionAtom(props.environmentId),
  );
  const tasksQuery = useEnvironmentQuery(
    serverEnvironment.scheduledTasksLive({ environmentId: props.environmentId, input: {} }),
    useMessages(),
  );
  const setTaskEnabled = useAtomCommand(serverEnvironment.setScheduledTaskEnabled, {
    label: "thread automation toggle",
  });
  const runTaskNow = useAtomCommand(serverEnvironment.runScheduledTaskNow, {
    label: "thread automation run now",
  });
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const navigate = useNavigate();
  const gt = useGT();
  const m = useMessages();
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);

  const boundTasks = (tasksQuery.data?.tasks ?? []).filter(
    (task) => task.threadId === props.threadId,
  );

  if (tasksQuery.error === null && boundTasks.length === 0) return null;

  const reportFailure = (title: string, error: unknown) => {
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title,
        description: thrownErrorMessage(error, m) ?? undefined,
      }),
    );
  };

  const toggleEnabled = async (task: ScheduledTask, enabled: boolean) => {
    if (
      busyTaskId !== null ||
      !readEnvironmentScope(props.environmentId, AuthOrchestrationOperateScope)
    )
      return;
    setBusyTaskId(task.id);
    const result = await setTaskEnabled({
      environmentId: props.environmentId,
      input: { id: task.id, enabled },
    });
    setBusyTaskId(null);
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      reportFailure(gt`Couldn't update the scheduled task`, squashAtomCommandFailure(result));
    }
  };

  const runNow = async (task: ScheduledTask) => {
    if (
      busyTaskId !== null ||
      !readEnvironmentScope(props.environmentId, AuthOrchestrationOperateScope)
    )
      return;
    setBusyTaskId(task.id);
    const result = await runTaskNow({
      environmentId: props.environmentId,
      input: { id: task.id },
    });
    setBusyTaskId(null);
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      reportFailure(gt`Couldn't run the scheduled task`, squashAtomCommandFailure(result));
    }
  };

  return (
    <ThreadDetailsSection
      headingId="thread-details-automations-heading"
      title={gt`Scheduled tasks`}
      data-thread-automations-panel
      actions={
        <SharedTooltipTrigger
          render={
            <ThreadDetailsControl
              size="icon-xs"
              variant="ghost"
              part="icon"
              aria-label={gt`Manage scheduled tasks`}
              onClick={() =>
                void navigate({
                  to: "/settings/scheduled-tasks",
                  search: { environmentId: props.environmentId },
                })
              }
            >
              <Settings2Icon className="size-3.5" />
            </ThreadDetailsControl>
          }
          label={
            <>
              <T>Manage scheduled tasks</T>
            </>
          }
        />
      }
    >
      <ul className="m-0 max-h-[13.5rem] list-none overflow-y-auto p-0">
        {boundTasks.map((task) => (
          <li
            key={task.id}
            className={cn(
              "group flex items-center rounded-lg py-1.5",
              THREAD_DETAILS_PANEL_ROW_CONTENT_CLASS,
            )}
          >
            <CalendarClockIcon className={THREAD_DETAILS_PANEL_ICON_CLASS} />
            <SharedTooltipTrigger
              render={<div className="min-w-0 flex-1" />}
              label={
                <>
                  <p className="font-medium">{task.title}</p>
                  <p className="text-muted-foreground">
                    {taskScheduleLine(task, timestampFormat, tasksQuery.data?.timeZone, m)}
                  </p>
                  {task.lastRunStatus === "failed" && lastRunFailure(task, m) === null ? (
                    <p className="line-clamp-6 text-muted-foreground wrap-anywhere">
                      {serverFailureText(task.lastRunError ?? "", m)}
                    </p>
                  ) : null}
                </>
              }
              side="left"
            >
              <span className="line-clamp-2 text-sm font-medium wrap-anywhere text-foreground">
                {task.title}
              </span>
              <p className="text-2xs text-muted-foreground">
                {taskScheduleLine(task, timestampFormat, tasksQuery.data?.timeZone, m)}
              </p>
              {task.lastRunStatus === "failed" ? (
                <p className="flex items-start gap-1 text-2xs text-error-foreground">
                  <CircleAlertIcon aria-hidden className="mt-0.5 size-3 shrink-0" />
                  {lastRunFailure(task, m) ?? gt`The last run failed`}
                </p>
              ) : null}
            </SharedTooltipTrigger>
            <Menu>
              <MenuTrigger
                render={
                  <ThreadDetailsControl
                    size="icon-xs"
                    variant="ghost"
                    part="icon"
                    aria-label={gt`Actions for ${{ title: task.title }}`}
                  />
                }
              >
                <EllipsisIcon className="size-3.5" />
              </MenuTrigger>
              <MenuPopup align="end">
                {/* Webhook tasks need a request from their URL. */}
                {task.schedule.type === "webhook" ? null : (
                  <MenuItem
                    disabled={
                      !canOperate || busyTaskId !== null || task.lastRunStatus === "running"
                    }
                    onClick={() => void runNow(task)}
                  >
                    <PlayIcon />
                    <T>Run now</T>
                  </MenuItem>
                )}
                <MenuItem
                  onClick={() =>
                    void navigate({
                      to: "/settings/scheduled-tasks",
                      search: { environmentId: props.environmentId, taskId: task.id },
                    })
                  }
                >
                  {canOperate ? <PencilIcon /> : <EyeIcon />}
                  {canOperate ? (
                    <T>Edit</T>
                  ) : (
                    <T context="verb, opens a scheduled task that cannot be changed">View</T>
                  )}
                </MenuItem>
              </MenuPopup>
            </Menu>
            <Switch
              checked={task.enabled}
              disabled={!canOperate}
              aria-label={
                task.enabled
                  ? gt`Pause ${{ title: task.title }}`
                  : gt`Resume ${{ title: task.title }}`
              }
              onCheckedChange={(enabled) => void toggleEnabled(task, enabled)}
            />
          </li>
        ))}
      </ul>
      {/* Kept last: the details card treats a section whose last child is empty as empty. */}
      {tasksQuery.error !== null ? (
        <p className="px-2.5 py-1.5 text-xs text-error-foreground">
          <T>
            Couldn't load scheduled tasks: <Var>{tasksQuery.error}</Var>
          </T>
        </p>
      ) : null}
    </ThreadDetailsSection>
  );
}
