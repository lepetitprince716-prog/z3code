import { useAtomValue } from "@effect/atom-react";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { T, useGT, useMessages, Var } from "gt-react";
import { useState } from "react";

import { useEnvironmentQueryData } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { toastManager } from "../ui/toast";

/**
 * The task a thread was assigned. Once the thread finishes with the task still in progress and
 * held, closing or releasing it is the user's click.
 */
export function ThreadTaskActions({
  environmentId,
  threadId,
}: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}) {
  const gt = useGT();
  const messages = useMessages();
  const supported = useAtomValue(serverEnvironment.configValueAtom(environmentId))?.environment
    .capabilities.tasks;
  const assignment = useEnvironmentQueryData(
    supported === true ? serverEnvironment.tasksAssignments({ environmentId, input: {} }) : null,
  )?.assignments.find((candidate) => candidate.threadId === threadId);
  const canWrite = useAtomValue(serverEnvironment.closeTask.permissionAtom(environmentId));
  const closeTask = useAtomCommand(serverEnvironment.closeTask, { label: "task close" });
  const releaseTask = useAtomCommand(serverEnvironment.releaseTask, { label: "task release" });
  const [busy, setBusy] = useState(false);
  if (assignment === undefined) return null;

  const act = async (action: "close" | "release") => {
    if (busy) return;
    setBusy(true);
    const command = action === "close" ? closeTask : releaseTask;
    const result = await command({ environmentId, input: { threadId } });
    setBusy(false);
    if (result._tag === "Success") {
      if (result.value.outcome === "skipped") {
        toastManager.add({
          type: "info",
          title: gt`${{ task: assignment.taskId }} changed elsewhere`,
          description: gt`The task was no longer in progress under this thread, so it was left as it is.`,
        });
      }
    } else if (!isAtomCommandInterrupted(result)) {
      toastManager.add({
        type: "error",
        title:
          action === "close"
            ? gt`Could not close ${{ task: assignment.taskId }}`
            : gt`Could not release ${{ task: assignment.taskId }}`,
        description:
          thrownErrorMessage(squashAtomCommandFailure(result), messages) ??
          gt`Check the connection and try again.`,
      });
    }
  };

  return (
    <span className="inline-flex shrink-0 items-center gap-1.5">
      <SharedTooltipTrigger
        render={<span className="text-xs text-muted-foreground" />}
        label={assignment.taskTitle}
      >
        {assignment.state === "waiting" ? (
          <span className="text-attention-foreground">
            <T>
              <Var>{assignment.taskId}</Var> waits on you
            </T>
          </span>
        ) : (
          assignment.taskId
        )}
      </SharedTooltipTrigger>
      {assignment.state === "finished" ? (
        <>
          <Button
            variant="outline"
            size="xs"
            disabled={!canWrite || busy}
            onClick={() => void act("close")}
          >
            <T>Close task</T>
          </Button>
          <Button
            variant="ghost"
            size="xs"
            disabled={!canWrite || busy}
            onClick={() => void act("release")}
          >
            <T>Release task</T>
          </Button>
        </>
      ) : null}
    </span>
  );
}
