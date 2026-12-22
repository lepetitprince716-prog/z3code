import {
  ORCHESTRATION_V2_WORKSPACE_PREPARATION_FAILURE_CODE,
  type OrchestrationV2ProviderFailure,
  type OrchestrationV2TurnItem,
} from "@t3tools/contracts";
import { CircleAlertIcon, ExternalLinkIcon, RotateCcwIcon } from "lucide-react";
import { msg, T, useGT, useMessages } from "gt-react";
import { use } from "react";

import { cn } from "~/lib/utils";
import { formatUpcomingTimestamp } from "../../timestampFormat";
import { Button, InlineButton } from "../ui/button";
import { TimelineRowTimestamp } from "./TimelineRowParts";
import { TimelineRowCtx, type TimelineWorkEntry } from "./timelineRowContext";
import { DisclosureChevron, WorkLogDetails, WorkLogRow } from "./WorkLog";

const FAILURE_REASONS: Readonly<Record<OrchestrationV2ProviderFailure["class"], string>> = {
  usage_limit: msg("Usage limit reached"),
  provider_error: msg("The provider returned an error"),
  transport_error: msg("The connection to the provider was lost"),
  permission_error: msg("The provider refused access"),
  validation_error: msg("The provider did not accept this message"),
  unknown: msg("The agent stopped unexpectedly"),
};

/** How a run failed, in words, with what to do about it; the provider's own text opens below. */
export function TimelineFailureRow({
  entry,
  item,
  expanded,
  onToggle,
}: {
  readonly entry: TimelineWorkEntry;
  readonly item: Extract<OrchestrationV2TurnItem, { readonly type: "error" }>;
  readonly expanded: boolean;
  readonly onToggle: () => void;
}) {
  const ctx = use(TimelineRowCtx);
  const gt = useGT();
  const m = useMessages();
  const { failure, runId } = item;
  const limited = failure.class === "usage_limit";
  // The server titles only the failures it can name. The rest arrive as "Provider error".
  const named = item.retry !== undefined || (item.title ?? "Provider error") !== "Provider error";
  const reason = named ? entry.label : m(FAILURE_REASONS[failure.class]);
  // The reset time is the viewer's local time; naming the zone keeps it
  // unambiguous. Both read the zone now, since the device's can change.
  const timeZone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
  const limitLabel = failure.resetAt
    ? gt`Usage limit reached. Retry after ${{
        resetTime: `${formatUpcomingTimestamp(failure.resetAt, ctx.timestampFormat, undefined, timeZone, m)} (${timeZone})`,
      }}.`
    : gt`Usage limit reached.`;
  const retry =
    runId === null
      ? null
      : failure.code === ORCHESTRATION_V2_WORKSPACE_PREPARATION_FAILURE_CODE
        ? ctx.retryableWorkspacePreparationRunIds.has(runId)
          ? ctx.onRetryWorkspacePreparation
          : null
        : !limited && ctx.retryableRunId === runId
          ? ctx.onRetryRun
          : null;
  const original = limited || failure.message === reason ? null : failure.message;
  const tone = limited ? "text-warning-foreground" : "text-error-foreground";
  return (
    <WorkLogRow
      data-v2-item-type="error"
      data-v2-item-visibility={entry.projectedItem?.visibility}
      wrapLabel
      icon={<CircleAlertIcon aria-hidden className={cn("size-4", tone)} />}
      label={
        limited ? (
          <span className={cn("font-medium", tone)}>{limitLabel}</span>
        ) : (
          <>
            <span className={cn("me-2 font-medium", tone)}>
              <T>Failed</T>
            </span>
            <span className="text-foreground">{reason}</span>
          </>
        )
      }
      trailing={
        <TimelineRowTimestamp
          createdAt={entry.createdAt}
          timestampFormat={ctx.timestampFormat}
          alwaysVisible
        />
      }
    >
      {retry === null && original === null && failure.verificationUrl === undefined ? null : (
        <div className="ms-7 flex flex-wrap items-center gap-3 py-1">
          {failure.verificationUrl === undefined ? null : (
            <Button
              size="sm"
              variant="outline"
              render={
                <a href={failure.verificationUrl} target="_blank" rel="noopener noreferrer" />
              }
            >
              <T>Verify Google account</T>
              <ExternalLinkIcon aria-hidden />
            </Button>
          )}
          {retry === null || runId === null ? null : (
            <Button type="button" size="sm" variant="outline" onClick={() => retry(runId)}>
              <RotateCcwIcon aria-hidden />
              <T>Retry</T>
            </Button>
          )}
          {original === null ? null : (
            <InlineButton tone="meta" aria-expanded={expanded} onClick={onToggle}>
              <span className="inline-flex items-center gap-1">
                <T>Details</T>
                <DisclosureChevron expanded={expanded} />
              </span>
            </InlineButton>
          )}
        </div>
      )}
      {original !== null && expanded ? (
        <div className="ms-7">
          <WorkLogDetails kind="panel">
            <p className="text-sm leading-relaxed break-words whitespace-pre-wrap text-foreground">
              {original}
            </p>
          </WorkLogDetails>
        </div>
      ) : null}
    </WorkLogRow>
  );
}
