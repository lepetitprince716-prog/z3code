import { mFallback, msg, plural, part } from "gt-i18n";
import type { M } from "gt-i18n";
import type { T3McpToolSummaryAction } from "@t3tools/shared/t3McpToolPresentation";

export interface T3ToolSummaryCall {
  readonly input: unknown;
  readonly output: unknown;
  readonly outcome: "completed" | "failed" | "unfinished";
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function id(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

interface ToolResult {
  readonly data?: Record<string, unknown>;
  readonly failed: boolean;
}

function readResult(value: unknown, depth = 0): ToolResult {
  if (depth > 4) return { failed: false };
  if (typeof value === "string") {
    try {
      return readResult(JSON.parse(value), depth + 1);
    } catch {
      return { failed: false };
    }
  }
  if (Array.isArray(value)) {
    let data: ToolResult["data"];
    let failed = false;
    for (const block of value) {
      const record = asRecord(block);
      const text = record?.text ?? asRecord(record?.content)?.text;
      const result = readResult(asRecord(text)?.text ?? text, depth + 1);
      data ??= result.data;
      failed ||= result.failed;
    }
    return { ...(data ? { data } : {}), failed };
  }
  const record = asRecord(value);
  if (!record) return { failed: false };
  const failed =
    record.isError === true ||
    record.is_error === true ||
    (typeof record._tag === "string" && /(?:Error|Failure)$/.test(record._tag)) ||
    record.error != null;
  const content = record.structuredContent ?? record.content;
  if (content !== undefined) {
    const result = readResult(content, depth + 1);
    return { ...(result.data ? { data: result.data } : {}), failed: failed || result.failed };
  }
  return { data: record, failed };
}

function readInput(value: unknown): Record<string, unknown> | undefined {
  const input = readResult(value).data;
  // Historical Cursor items retain the MCP args envelope.
  return input && typeof input.toolName === "string" ? asRecord(input.args) : input;
}

/** MCP errors can be returned as data even when the provider completed the tool call. */
export function t3ToolResultIndicatesFailure(output: unknown): boolean {
  return readResult(output).failed;
}

function countEntities(ids: ReadonlyArray<string | undefined>): number {
  return (
    new Set(ids.filter((value) => value !== undefined)).size +
    ids.filter((value) => value === undefined).length
  );
}

export function summarizeT3ToolCalls(
  action: T3McpToolSummaryAction,
  calls: ReadonlyArray<T3ToolSummaryCall>,
  resolve: M = mFallback,
): { label: string; failedCount: number } {
  const results = calls.map((call) => {
    const result = readResult(call.output);
    return {
      input: readInput(call.input),
      output: result.data,
      outcome: result.failed ? ("failed" as const) : call.outcome,
    };
  });
  const completed = results.filter((call) => call.outcome === "completed");
  let failedCount = results.filter((call) => call.outcome === "failed").length;
  const done = completed.length > 0;
  const selected = done ? completed : results;
  const entityIds = (key: string) =>
    selected.map((call) => id(call.output?.[key]) ?? id(call.input?.[key]));
  const projectIds = selected.map(
    (call) => id(call.output?.id) ?? id(call.output?.projectId) ?? id(call.input?.projectId),
  );
  const threadIds = selected.map(
    (call) =>
      id(call.output?.threadId) ??
      id(asRecord(call.output?.thread)?.threadId) ??
      id(call.input?.threadId),
  );
  // A name means one server per environment and project: the same name elsewhere is another.
  const mcpServerIds = selected.map((call) => {
    const name = id(call.input?.name);
    return name === undefined
      ? undefined
      : `${id(call.input?.environmentId) ?? ""}\n${id(call.input?.projectId) ?? ""}\n${name}`;
  });
  let label: string;
  switch (action) {
    case "delegate": {
      const count = countEntities(entityIds("taskId"));
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Delegated ${{ count }} task`,
                other: part`Delegated ${{ count }} tasks`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to delegate ${{ count }} task`,
                other: part`Tried to delegate ${{ count }} tasks`,
              },
            )}`,
          );
      break;
    }
    case "thread-interrupt": {
      const count = countEntities(threadIds);
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Requested interrupts for ${{ count }} thread`,
                other: part`Requested interrupts for ${{ count }} threads`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to interrupt ${{ count }} thread`,
                other: part`Tried to interrupt ${{ count }} threads`,
              },
            )}`,
          );
      break;
    }
    case "workflow-stop": {
      const count = countEntities(entityIds("subagentId"));
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Requested stops for ${{ count }} workflow`,
                other: part`Requested stops for ${{ count }} workflows`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to stop ${{ count }} workflow`,
                other: part`Tried to stop ${{ count }} workflows`,
              },
            )}`,
          );
      break;
    }
    case "task-cancel": {
      const count = countEntities(entityIds("taskId"));
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Requested cancellation of ${{ count }} task`,
                other: part`Requested cancellation of ${{ count }} tasks`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to cancel ${{ count }} task`,
                other: part`Tried to cancel ${{ count }} tasks`,
              },
            )}`,
          );
      break;
    }
    case "schedule-create": {
      const count = countEntities(entityIds("scheduledTaskId"));
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Scheduled ${{ count }} task`,
                other: part`Scheduled ${{ count }} tasks`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to schedule ${{ count }} task`,
                other: part`Tried to schedule ${{ count }} tasks`,
              },
            )}`,
          );
      break;
    }
    case "schedule-update": {
      const count = countEntities(entityIds("scheduledTaskId"));
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Updated ${{ count }} scheduled task`,
                other: part`Updated ${{ count }} scheduled tasks`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to update ${{ count }} scheduled task`,
                other: part`Tried to update ${{ count }} scheduled tasks`,
              },
            )}`,
          );
      break;
    }
    case "schedule-delete": {
      const count = countEntities(entityIds("scheduledTaskId"));
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Requested deletion of ${{ count }} scheduled task`,
                other: part`Requested deletion of ${{ count }} scheduled tasks`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to delete ${{ count }} scheduled task`,
                other: part`Tried to delete ${{ count }} scheduled tasks`,
              },
            )}`,
          );
      break;
    }
    case "schedule-run": {
      const count = selected.length;
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Requested ${{ count }} scheduled task run`,
                other: part`Requested ${{ count }} scheduled task runs`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to request ${{ count }} scheduled task run`,
                other: part`Tried to request ${{ count }} scheduled task runs`,
              },
            )}`,
          );
      break;
    }
    case "thread-fork": {
      const count = selected.length;
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Requested ${{ count }} thread fork`,
                other: part`Requested ${{ count }} thread forks`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to request ${{ count }} thread fork`,
                other: part`Tried to request ${{ count }} thread forks`,
              },
            )}`,
          );
      break;
    }
    case "thread-merge": {
      const count = selected.length;
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Requested ${{ count }} context merge`,
                other: part`Requested ${{ count }} context merges`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to request ${{ count }} context merge`,
                other: part`Tried to request ${{ count }} context merges`,
              },
            )}`,
          );
      break;
    }
    case "thread-update": {
      const count = countEntities(threadIds);
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Updated ${{ count }} thread`,
                other: part`Updated ${{ count }} threads`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to update ${{ count }} thread`,
                other: part`Tried to update ${{ count }} threads`,
              },
            )}`,
          );
      break;
    }
    case "queue-read": {
      const count = countEntities(entityIds("queuedRunId"));
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Read ${{ count }} queued message`,
                other: part`Read ${{ count }} queued messages`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to read ${{ count }} queued message`,
                other: part`Tried to read ${{ count }} queued messages`,
              },
            )}`,
          );
      break;
    }
    case "queue-edit": {
      const count = countEntities(entityIds("queuedRunId"));
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Edited ${{ count }} queued message`,
                other: part`Edited ${{ count }} queued messages`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to edit ${{ count }} queued message`,
                other: part`Tried to edit ${{ count }} queued messages`,
              },
            )}`,
          );
      break;
    }
    case "queue-cancel": {
      const count = countEntities(entityIds("queuedRunId"));
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Requested cancellation of ${{ count }} queued run`,
                other: part`Requested cancellation of ${{ count }} queued runs`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to cancel ${{ count }} queued run`,
                other: part`Tried to cancel ${{ count }} queued runs`,
              },
            )}`,
          );
      break;
    }
    case "queue-reorder": {
      const count = countEntities(entityIds("queuedRunId"));
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Reordered ${{ count }} queued run`,
                other: part`Reordered ${{ count }} queued runs`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to reorder ${{ count }} queued run`,
                other: part`Tried to reorder ${{ count }} queued runs`,
              },
            )}`,
          );
      break;
    }
    case "queue-steer": {
      const count = countEntities(entityIds("queuedRunId"));
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Requested steering with ${{ count }} queued message`,
                other: part`Requested steering with ${{ count }} queued messages`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to steer with ${{ count }} queued message`,
                other: part`Tried to steer with ${{ count }} queued messages`,
              },
            )}`,
          );
      break;
    }
    case "question-read": {
      const count = countEntities(entityIds("requestId"));
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Read ${{ count }} pending question request`,
                other: part`Read ${{ count }} pending question requests`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to read ${{ count }} pending question request`,
                other: part`Tried to read ${{ count }} pending question requests`,
              },
            )}`,
          );
      break;
    }
    case "question-respond": {
      const count = countEntities(entityIds("requestId"));
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Answered ${{ count }} pending question request`,
                other: part`Answered ${{ count }} pending question requests`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to answer ${{ count }} pending question request`,
                other: part`Tried to answer ${{ count }} pending question requests`,
              },
            )}`,
          );
      break;
    }
    case "secret-request": {
      const count = selected.length;
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Asked for ${{ count }} secret`,
                other: part`Asked for ${{ count }} secrets`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to ask for ${{ count }} secret`,
                other: part`Tried to ask for ${{ count }} secrets`,
              },
            )}`,
          );
      break;
    }
    case "worktree-handoff": {
      const count = countEntities(entityIds("worktreePath"));
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Handed off to ${{ count }} worktree`,
                other: part`Handed off to ${{ count }} worktrees`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to hand off to ${{ count }} worktree`,
                other: part`Tried to hand off to ${{ count }} worktrees`,
              },
            )}`,
          );
      break;
    }
    case "project-read": {
      const count = countEntities(projectIds);
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Read ${{ count }} project`,
                other: part`Read ${{ count }} projects`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to read ${{ count }} project`,
                other: part`Tried to read ${{ count }} projects`,
              },
            )}`,
          );
      break;
    }
    case "project-create": {
      const count = countEntities(projectIds);
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Registered ${{ count }} project`,
                other: part`Registered ${{ count }} projects`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to register ${{ count }} project`,
                other: part`Tried to register ${{ count }} projects`,
              },
            )}`,
          );
      break;
    }
    case "project-update": {
      const count = countEntities(projectIds);
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Updated ${{ count }} project`,
                other: part`Updated ${{ count }} projects`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to update ${{ count }} project`,
                other: part`Tried to update ${{ count }} projects`,
              },
            )}`,
          );
      break;
    }
    case "project-delete": {
      const count = countEntities(projectIds);
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Deleted ${{ count }} project`,
                other: part`Deleted ${{ count }} projects`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to delete ${{ count }} project`,
                other: part`Tried to delete ${{ count }} projects`,
              },
            )}`,
          );
      break;
    }
    case "project-clone": {
      const count = countEntities(entityIds("cwd"));
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Cloned ${{ count }} repository`,
                other: part`Cloned ${{ count }} repositories`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to clone ${{ count }} repository`,
                other: part`Tried to clone ${{ count }} repositories`,
              },
            )}`,
          );
      break;
    }
    case "environment-link": {
      const count = selected.length;
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Asked to link ${{ count }} environment`,
                other: part`Asked to link ${{ count }} environments`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to ask to link ${{ count }} environment`,
                other: part`Tried to ask to link ${{ count }} environments`,
              },
            )}`,
          );
      break;
    }
    case "environment-unlink": {
      const count = countEntities(entityIds("environmentId"));
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Forgot ${{ count }} linked environment`,
                other: part`Forgot ${{ count }} linked environments`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to forget ${{ count }} linked environment`,
                other: part`Tried to forget ${{ count }} linked environments`,
              },
            )}`,
          );
      break;
    }
    case "attachment-prepare": {
      const count = countEntities(entityIds("attachmentId"));
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Prepared ${{ count }} attachment upload`,
                other: part`Prepared ${{ count }} attachment uploads`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to prepare ${{ count }} attachment upload`,
                other: part`Tried to prepare ${{ count }} attachment uploads`,
              },
            )}`,
          );
      break;
    }
    case "attachment-discard": {
      const count = countEntities(entityIds("attachmentId"));
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Discarded ${{ count }} pending attachment`,
                other: part`Discarded ${{ count }} pending attachments`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to discard ${{ count }} pending attachment`,
                other: part`Tried to discard ${{ count }} pending attachments`,
              },
            )}`,
          );
      break;
    }
    case "html-preview": {
      const count = selected.length;
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Previewed ${{ count }} HTML page`,
                other: part`Previewed ${{ count }} HTML pages`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to preview ${{ count }} HTML page`,
                other: part`Tried to preview ${{ count }} HTML pages`,
              },
            )}`,
          );
      break;
    }
    case "html-render": {
      const count = selected.length;
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Rendered ${{ count }} HTML page`,
                other: part`Rendered ${{ count }} HTML pages`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to render ${{ count }} HTML page`,
                other: part`Tried to render ${{ count }} HTML pages`,
              },
            )}`,
          );
      break;
    }
    case "send-to-user": {
      const count = selected.length;
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Sent ${{ count }} message`,
                other: part`Sent ${{ count }} messages`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to send ${{ count }} message`,
                other: part`Tried to send ${{ count }} messages`,
              },
            )}`,
          );
      break;
    }
    case "thread-list": {
      const count = selected.length;
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Listed threads ${{ count }} time`,
                other: part`Listed threads ${{ count }} times`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to list threads ${{ count }} time`,
                other: part`Tried to list threads ${{ count }} times`,
              },
            )}`,
          );
      break;
    }
    case "task-status": {
      const count = selected.length;
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Checked task status ${{ count }} time`,
                other: part`Checked task status ${{ count }} times`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to check task status ${{ count }} time`,
                other: part`Tried to check task status ${{ count }} times`,
              },
            )}`,
          );
      break;
    }
    case "background-wait": {
      const count = selected.length;
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Updated background waits ${{ count }} time`,
                other: part`Updated background waits ${{ count }} times`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to update background waits ${{ count }} time`,
                other: part`Tried to update background waits ${{ count }} times`,
              },
            )}`,
          );
      break;
    }
    case "schedule-list": {
      const count = selected.length;
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Listed scheduled tasks ${{ count }} time`,
                other: part`Listed scheduled tasks ${{ count }} times`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to list scheduled tasks ${{ count }} time`,
                other: part`Tried to list scheduled tasks ${{ count }} times`,
              },
            )}`,
          );
      break;
    }
    case "thread-configuration": {
      const count = selected.length;
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Checked thread configuration ${{ count }} time`,
                other: part`Checked thread configuration ${{ count }} times`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to check thread configuration ${{ count }} time`,
                other: part`Tried to check thread configuration ${{ count }} times`,
              },
            )}`,
          );
      break;
    }
    case "thread-configure": {
      const count = selected.length;
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Set thread model ${{ count }} time`,
                other: part`Set thread model ${{ count }} times`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to set thread model ${{ count }} time`,
                other: part`Tried to set thread model ${{ count }} times`,
              },
            )}`,
          );
      break;
    }
    case "thread-search": {
      const count = selected.length;
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Searched threads ${{ count }} time`,
                other: part`Searched threads ${{ count }} times`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to search threads ${{ count }} time`,
                other: part`Tried to search threads ${{ count }} times`,
              },
            )}`,
          );
      break;
    }
    case "thread-transfers": {
      const count = selected.length;
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Checked thread transfers ${{ count }} time`,
                other: part`Checked thread transfers ${{ count }} times`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to check thread transfers ${{ count }} time`,
                other: part`Tried to check thread transfers ${{ count }} times`,
              },
            )}`,
          );
      break;
    }
    case "thread-organize": {
      const count = selected.length;
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Organized threads ${{ count }} time`,
                other: part`Organized threads ${{ count }} times`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to organize threads ${{ count }} time`,
                other: part`Tried to organize threads ${{ count }} times`,
              },
            )}`,
          );
      break;
    }
    case "queue-list": {
      const count = selected.length;
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Listed queued messages ${{ count }} time`,
                other: part`Listed queued messages ${{ count }} times`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to list queued messages ${{ count }} time`,
                other: part`Tried to list queued messages ${{ count }} times`,
              },
            )}`,
          );
      break;
    }
    case "question-list": {
      const count = selected.length;
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Listed pending questions ${{ count }} time`,
                other: part`Listed pending questions ${{ count }} times`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to list pending questions ${{ count }} time`,
                other: part`Tried to list pending questions ${{ count }} times`,
              },
            )}`,
          );
      break;
    }
    case "worktree-list": {
      const count = selected.length;
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Listed workspace branches ${{ count }} time`,
                other: part`Listed workspace branches ${{ count }} times`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to list workspace branches ${{ count }} time`,
                other: part`Tried to list workspace branches ${{ count }} times`,
              },
            )}`,
          );
      break;
    }
    case "worktree-status": {
      const count = selected.length;
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Checked worktree status ${{ count }} time`,
                other: part`Checked worktree status ${{ count }} times`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to check worktree status ${{ count }} time`,
                other: part`Tried to check worktree status ${{ count }} times`,
              },
            )}`,
          );
      break;
    }
    case "project-list": {
      const count = selected.length;
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Listed projects ${{ count }} time`,
                other: part`Listed projects ${{ count }} times`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to list projects ${{ count }} time`,
                other: part`Tried to list projects ${{ count }} times`,
              },
            )}`,
          );
      break;
    }
    case "environment-read": {
      const count = selected.length;
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Checked environment preferences ${{ count }} time`,
                other: part`Checked environment preferences ${{ count }} times`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to check environment preferences ${{ count }} time`,
                other: part`Tried to check environment preferences ${{ count }} times`,
              },
            )}`,
          );
      break;
    }
    case "environment-update": {
      const count = selected.length;
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Updated environment preferences ${{ count }} time`,
                other: part`Updated environment preferences ${{ count }} times`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to update environment preferences ${{ count }} time`,
                other: part`Tried to update environment preferences ${{ count }} times`,
              },
            )}`,
          );
      break;
    }
    case "theme-read": {
      const count = selected.length;
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Checked themes ${{ count }} time`,
                other: part`Checked themes ${{ count }} times`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to check themes ${{ count }} time`,
                other: part`Tried to check themes ${{ count }} times`,
              },
            )}`,
          );
      break;
    }
    case "theme-set": {
      const count = selected.length;
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Set the theme ${{ count }} time`,
                other: part`Set the theme ${{ count }} times`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to set the theme ${{ count }} time`,
                other: part`Tried to set the theme ${{ count }} times`,
              },
            )}`,
          );
      break;
    }
    case "mcp-server-list": {
      const count = selected.length;
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Checked MCP servers ${{ count }} time`,
                other: part`Checked MCP servers ${{ count }} times`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to check MCP servers ${{ count }} time`,
                other: part`Tried to check MCP servers ${{ count }} times`,
              },
            )}`,
          );
      break;
    }
    case "mcp-server-update": {
      const count = countEntities(mcpServerIds);
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Set up ${{ count }} MCP server`,
                other: part`Set up ${{ count }} MCP servers`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to set up ${{ count }} MCP server`,
                other: part`Tried to set up ${{ count }} MCP servers`,
              },
            )}`,
          );
      break;
    }
    case "mcp-server-remove": {
      const count = countEntities(mcpServerIds);
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Removed ${{ count }} MCP server`,
                other: part`Removed ${{ count }} MCP servers`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to remove ${{ count }} MCP server`,
                other: part`Tried to remove ${{ count }} MCP servers`,
              },
            )}`,
          );
      break;
    }
    case "environment-links": {
      const count = selected.length;
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Listed linked environments ${{ count }} time`,
                other: part`Listed linked environments ${{ count }} times`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to list linked environments ${{ count }} time`,
                other: part`Tried to list linked environments ${{ count }} times`,
              },
            )}`,
          );
      break;
    }
    case "browser": {
      const count = selected.length;
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Used browser ${{ count }} time`,
                other: part`Used browser ${{ count }} times`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to use browser ${{ count }} time`,
                other: part`Tried to use browser ${{ count }} times`,
              },
            )}`,
          );
      break;
    }
    case "device": {
      const count = selected.length;
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Used device controls ${{ count }} time`,
                other: part`Used device controls ${{ count }} times`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to use device controls ${{ count }} time`,
                other: part`Tried to use device controls ${{ count }} times`,
              },
            )}`,
          );
      break;
    }
    case "capabilities": {
      const count = selected.length;
      label = done
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Checked orchestration capabilities ${{ count }} time`,
                other: part`Checked orchestration capabilities ${{ count }} times`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Tried to check orchestration capabilities ${{ count }} time`,
                other: part`Tried to check orchestration capabilities ${{ count }} times`,
              },
            )}`,
          );
      break;
    }
    case "thread-read": {
      if (threadIds.every((value) => value !== undefined)) {
        const count = new Set(threadIds).size;
        label = done
          ? resolve(
              msg`${plural(
                { count },
                {
                  one: part`Read ${{ count }} thread`,
                  other: part`Read ${{ count }} threads`,
                },
              )}`,
            )
          : resolve(
              msg`${plural(
                { count },
                {
                  one: part`Tried to read ${{ count }} thread`,
                  other: part`Tried to read ${{ count }} threads`,
                },
              )}`,
            );
      } else {
        const count = selected.length;
        label = done
          ? resolve(
              msg`${plural(
                { count },
                {
                  one: part`Read threads ${{ count }} time`,
                  other: part`Read threads ${{ count }} times`,
                },
              )}`,
            )
          : resolve(
              msg`${plural(
                { count },
                {
                  one: part`Tried to read threads ${{ count }} time`,
                  other: part`Tried to read threads ${{ count }} times`,
                },
              )}`,
            );
      }
      break;
    }
    case "thread-wait": {
      if (threadIds.every((value) => value !== undefined)) {
        const count = new Set(threadIds).size;
        label = done
          ? resolve(
              msg`${plural(
                { count },
                {
                  one: part`Waited on ${{ count }} thread`,
                  other: part`Waited on ${{ count }} threads`,
                },
              )}`,
            )
          : resolve(
              msg`${plural(
                { count },
                {
                  one: part`Tried to wait on ${{ count }} thread`,
                  other: part`Tried to wait on ${{ count }} threads`,
                },
              )}`,
            );
      } else {
        const count = selected.length;
        label = done
          ? resolve(
              msg`${plural(
                { count },
                {
                  one: part`Waited on threads ${{ count }} time`,
                  other: part`Waited on threads ${{ count }} times`,
                },
              )}`,
            )
          : resolve(
              msg`${plural(
                { count },
                {
                  one: part`Tried to wait on threads ${{ count }} time`,
                  other: part`Tried to wait on threads ${{ count }} times`,
                },
              )}`,
            );
      }
      break;
    }
    case "thread-send": {
      const messages = countEntities(selected.map((call) => id(call.output?.messageId)));
      const threads = new Set(threadIds).size;
      if (!threadIds.every((value) => value !== undefined)) {
        const count = messages;
        label = done
          ? resolve(
              msg`${plural(
                { count },
                {
                  one: part`Sent ${{ count }} message`,
                  other: part`Sent ${{ count }} messages`,
                },
              )}`,
            )
          : resolve(
              msg`${plural(
                { count },
                {
                  one: part`Tried to send ${{ count }} message`,
                  other: part`Tried to send ${{ count }} messages`,
                },
              )}`,
            );
      } else if (messages === threads && messages > 1) {
        label = done
          ? resolve(
              msg`${plural(
                { threads },
                {
                  one: part`Sent messages to ${{ threads }} thread`,
                  other: part`Sent messages to ${{ threads }} threads`,
                },
              )}`,
            )
          : resolve(
              msg`${plural(
                { threads },
                {
                  one: part`Tried to send messages to ${{ threads }} thread`,
                  other: part`Tried to send messages to ${{ threads }} threads`,
                },
              )}`,
            );
      } else {
        label = done
          ? resolve(
              msg`${plural(
                { messages },
                {
                  one: part`Sent ${{ messages }} message to ${plural(
                    { threads },
                    {
                      one: part`${{ threads }} thread`,
                      other: part`${{ threads }} threads`,
                    },
                  )}`,
                  other: part`Sent ${{ messages }} messages to ${plural(
                    { threads },
                    {
                      one: part`${{ threads }} thread`,
                      other: part`${{ threads }} threads`,
                    },
                  )}`,
                },
              )}`,
            )
          : resolve(
              msg`${plural(
                { messages },
                {
                  one: part`Tried to send ${{ messages }} message to ${plural(
                    { threads },
                    {
                      one: part`${{ threads }} thread`,
                      other: part`${{ threads }} threads`,
                    },
                  )}`,
                  other: part`Tried to send ${{ messages }} messages to ${plural(
                    { threads },
                    {
                      one: part`${{ threads }} thread`,
                      other: part`${{ threads }} threads`,
                    },
                  )}`,
                },
              )}`,
            );
      }
      break;
    }
    case "thread-create": {
      const createdIds: string[] = [];
      const resultsKnown =
        completed.length > 0 &&
        completed.every((call) => {
          const threads = Array.isArray(call.output?.threads) ? call.output.threads : [call.output];
          return threads.every((thread) => {
            const record = asRecord(thread);
            if (record?.status === "rolled_back") return true;
            const threadId = id(record?.threadId);
            if (!threadId) return false;
            createdIds.push(threadId);
            return true;
          });
        });
      if (resultsKnown) {
        const count = new Set(createdIds).size;
        label = resolve(
          msg`${plural(
            { count },
            {
              one: part`Created ${{ count }} thread`,
              other: part`Created ${{ count }} threads`,
            },
          )}`,
        );
      } else {
        const count = selected.length;
        label = resolve(
          msg`${plural(
            { count },
            {
              one: part`Requested thread creation ${{ count }} time`,
              other: part`Requested thread creation ${{ count }} times`,
            },
          )}`,
        );
      }
      break;
    }
    case "attachment-send": {
      const messages = new Map<string, (typeof selected)[number]>();
      selected.forEach((call, index) =>
        messages.set(id(call.output?.messageId) ?? `call-${index}`, call),
      );
      const attachments = [...messages.values()].reduce(
        (count, call) =>
          count + (Array.isArray(call.input?.attachments) ? call.input.attachments.length : 0),
        0,
      );
      const countsKnown = [...messages.values()].every(
        (call) => Array.isArray(call.input?.attachments) && call.input.attachments.length > 0,
      );
      const threads = new Set(threadIds).size;
      const count = selected.length;
      if (threadIds.every((value) => value !== undefined)) {
        label = countsKnown
          ? done
            ? resolve(
                msg`${plural(
                  { attachments },
                  {
                    one: part`Sent ${{ attachments }} attachment to ${plural(
                      { threads },
                      {
                        one: part`${{ threads }} thread`,
                        other: part`${{ threads }} threads`,
                      },
                    )}`,
                    other: part`Sent ${{ attachments }} attachments to ${plural(
                      { threads },
                      {
                        one: part`${{ threads }} thread`,
                        other: part`${{ threads }} threads`,
                      },
                    )}`,
                  },
                )}`,
              )
            : resolve(
                msg`${plural(
                  { attachments },
                  {
                    one: part`Tried to send ${{ attachments }} attachment to ${plural(
                      { threads },
                      {
                        one: part`${{ threads }} thread`,
                        other: part`${{ threads }} threads`,
                      },
                    )}`,
                    other: part`Tried to send ${{ attachments }} attachments to ${plural(
                      { threads },
                      {
                        one: part`${{ threads }} thread`,
                        other: part`${{ threads }} threads`,
                      },
                    )}`,
                  },
                )}`,
              )
          : done
            ? resolve(
                msg`${plural(
                  { count },
                  {
                    one: part`Sent attachments to ${plural(
                      { threads },
                      {
                        one: part`${{ threads }} thread`,
                        other: part`${{ threads }} threads`,
                      },
                    )} ${{ count }} time`,
                    other: part`Sent attachments to ${plural(
                      { threads },
                      {
                        one: part`${{ threads }} thread`,
                        other: part`${{ threads }} threads`,
                      },
                    )} ${{ count }} times`,
                  },
                )}`,
              )
            : resolve(
                msg`${plural(
                  { count },
                  {
                    one: part`Tried to send attachments to ${plural(
                      { threads },
                      {
                        one: part`${{ threads }} thread`,
                        other: part`${{ threads }} threads`,
                      },
                    )} ${{ count }} time`,
                    other: part`Tried to send attachments to ${plural(
                      { threads },
                      {
                        one: part`${{ threads }} thread`,
                        other: part`${{ threads }} threads`,
                      },
                    )} ${{ count }} times`,
                  },
                )}`,
              );
      } else {
        label = countsKnown
          ? done
            ? resolve(
                msg`${plural(
                  { attachments },
                  {
                    one: part`Sent ${{ attachments }} attachment`,
                    other: part`Sent ${{ attachments }} attachments`,
                  },
                )}`,
              )
            : resolve(
                msg`${plural(
                  { attachments },
                  {
                    one: part`Tried to send ${{ attachments }} attachment`,
                    other: part`Tried to send ${{ attachments }} attachments`,
                  },
                )}`,
              )
          : done
            ? resolve(
                msg`${plural(
                  { count },
                  {
                    one: part`Sent attachments ${{ count }} time`,
                    other: part`Sent attachments ${{ count }} times`,
                  },
                )}`,
              )
            : resolve(
                msg`${plural(
                  { count },
                  {
                    one: part`Tried to send attachments ${{ count }} time`,
                    other: part`Tried to send attachments ${{ count }} times`,
                  },
                )}`,
              );
      }
      break;
    }
  }
  return { label, failedCount };
}
