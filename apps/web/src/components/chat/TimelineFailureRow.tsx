import { serverFailureText } from "@t3tools/client-runtime/errors";
import {
  ORCHESTRATION_V2_WORKSPACE_PREPARATION_FAILURE_CODE,
  type OrchestrationV2ProviderFailure,
  type OrchestrationV2TurnItem,
} from "@t3tools/contracts";
import { CircleAlertIcon, ExternalLinkIcon, RotateCcwIcon } from "lucide-react";
import { msg, T, useGT, useMessages } from "gt-react";
import { use, useLayoutEffect, useRef, useState } from "react";

import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import { formatUpcomingTimestamp } from "../../timestampFormat";
import { Button, InlineButton } from "../ui/button";
import { CodeMarks } from "../ui/code-marks";
import { TimelineRowTimestamp } from "./TimelineRowParts";
import { TimelineRowCtx, type TimelineWorkEntry } from "./timelineRowContext";
import { DisclosureChevron, WorkLogRow } from "./WorkLog";

const FAILURE_REASONS: Readonly<Record<OrchestrationV2ProviderFailure["class"], string>> = {
  usage_limit: msg("Usage limit reached"),
  provider_error: msg("The provider returned an error"),
  transport_error: msg("The connection to the provider was lost"),
  permission_error: msg("The provider refused access"),
  validation_error: msg("The provider did not accept this message"),
  unknown: msg("The agent stopped unexpectedly"),
};

// What the server writes when the provider gave no reason. The title says as much.
const NO_REASON = "Provider turn failed";

const comparable = (text: string) =>
  text
    .trim()
    .replace(/[.。]+$/u, "")
    .toLowerCase();

/** How a run failed: what happened, the provider's own reason, and what to do about it. */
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
  const [cutOff, setCutOff] = useState(false);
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
  const message = serverFailureText(failure.message, m);
  // A retry adds its delay to the message.
  const detail = entry.detail?.trim() || message;
  const repeatsTitle =
    comparable(detail) === comparable(reason) ||
    (detail === message &&
      [item.title ?? "", NO_REASON].some(
        (said) => comparable(said) === comparable(failure.message),
      ));
  const explanation = limited || repeatsTitle ? null : detail;
  const opens = explanation !== null && (cutOff || expanded);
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
      {explanation === null ? null : (
        <FailureExplanation
          key={explanation}
          text={explanation}
          expanded={expanded}
          onCutOffChange={setCutOff}
        />
      )}
      {retry === null && !opens && failure.verificationUrl === undefined ? null : (
        <div className="ms-7 flex flex-wrap items-center gap-3 py-1 text-sm">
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
          {opens ? (
            <InlineButton tone="meta" aria-expanded={expanded} onClick={onToggle}>
              <span className="inline-flex items-center gap-1">
                <T>Details</T>
                <DisclosureChevron expanded={expanded} />
              </span>
            </InlineButton>
          ) : null}
        </div>
      )}
    </WorkLogRow>
  );
}

/** Two lines of it, or all of it once opened. */
function FailureExplanation({
  text,
  expanded,
  onCutOffChange,
}: {
  readonly text: string;
  readonly expanded: boolean;
  readonly onCutOffChange: (cutOff: boolean) => void;
}) {
  const ref = useRef<HTMLParagraphElement>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- only layout knows whether two lines hold the text
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || expanded) return;
    const measure = () => onCutOffChange(element.scrollHeight > element.clientHeight + 1);
    measure();
    return observeResize(element, measure);
  }, [expanded, onCutOffChange]);
  return (
    <p
      ref={ref}
      className={cn(
        "ms-7 text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap text-muted-foreground",
        !expanded && "line-clamp-2",
      )}
    >
      <CodeMarks text={text} />
    </p>
  );
}
