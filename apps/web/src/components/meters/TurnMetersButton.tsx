import { formatDuration } from "@t3tools/shared/orchestrationTimingCopy";
import {
  type EnvironmentId,
  type RunId,
  type ThreadId,
  type ThreadMeters,
  type TurnMeters,
  turnMeterRates,
} from "@t3tools/contracts";
import { formatPercent, formatTokens } from "@t3tools/shared/usageFormat";
import { useGT, useLocale, useMessages } from "gt-react";

import { orchestrationEnvironment } from "../../state/orchestration";
import { useEnvironmentQuery } from "../../state/query";
import { InlineButton } from "../ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { formatExactTokens, formatMeterSeconds, formatMeterSpeed } from "./meterFormat";

interface MeterRow {
  readonly label: string;
  readonly value: string;
}

/** One run's duration and time to first token; its tokens, cache hits and speed open from there. */
export function TurnMetersButton({
  environmentId,
  threadId,
  runId,
  durationMs,
}: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly runId: RunId;
  readonly durationMs: number | null;
}) {
  const gt = useGT();
  const m = useMessages();
  const locale = useLocale();
  const query = useEnvironmentQuery<ThreadMeters, unknown>(
    orchestrationEnvironment.runMeters({ environmentId, input: { threadId, runId } }),
  );
  const meters = query.data?.meters;
  const rates = meters && turnMeterRates(meters);
  const reported = meters !== undefined && meters.reportedTurns > 0;
  const duration =
    durationMs === null
      ? null
      : durationMs < 1_000
        ? gt`took under 1s`
        : gt`took ${{ duration: formatDuration(durationMs, m) }}`;
  const firstToken =
    rates == null || rates.timeToFirstTokenMs === null
      ? null
      : gt`${{ seconds: formatMeterSeconds(rates.timeToFirstTokenMs, locale) }} s to first token`;
  const output =
    duration === null && reported
      ? gt({ context: "output tokens of one turn, e.g. 900 out" })`${{
          tokens: formatTokens(meters.outputTokens, locale),
        }} out`
      : null;
  const lead = duration ?? output;
  if (lead === null && firstToken === null) return null;
  const rows: ReadonlyArray<MeterRow> = [
    ...(reported ? tokenRows(meters, gt, locale) : []),
    ...(rates == null || rates.cacheHitRate === null
      ? []
      : [{ label: gt`Cache hit`, value: formatPercent(rates.cacheHitRate, 0, locale) }]),
    ...(rates == null || rates.outputTokensPerSecond === null
      ? []
      : [
          {
            label: gt`Output speed`,
            value: gt`${{ speed: formatMeterSpeed(rates.outputTokensPerSecond, locale) }} tokens/s`,
          },
        ]),
  ];
  const text = (
    <span>
      {lead}
      {firstToken === null ? null : (
        <span className={lead === null ? undefined : "max-md:hidden"}>
          {lead === null ? null : " · "}
          {firstToken}
        </span>
      )}
    </span>
  );
  if (rows.length === 0) return <p>{text}</p>;
  return (
    <Popover>
      <PopoverTrigger openOnHover render={<InlineButton tone="meta" touchTarget="padded" />}>
        {text}
      </PopoverTrigger>
      <PopoverPopup tooltipStyle side="top">
        <MeterRows rows={rows} />
      </PopoverPopup>
    </Popover>
  );
}

function tokenRows(
  meters: TurnMeters,
  gt: ReturnType<typeof useGT>,
  locale: string | undefined,
): ReadonlyArray<MeterRow> {
  const row = (label: string, tokens: number | undefined) =>
    tokens === undefined ? [] : [{ label, value: formatExactTokens(tokens, locale) }];
  return [
    ...row(gt({ context: "input tokens" })`Input`, meters.inputTokens),
    ...row(gt`Cache read`, meters.cacheReadTokens),
    ...row(gt`Cache write`, meters.cacheWriteTokens),
    ...row(gt({ context: "output tokens" })`Output`, meters.outputTokens),
  ];
}

/** Exact token counts behind the rounded figures. */
export function MeterTokenBreakdown({ meters }: { readonly meters: TurnMeters }) {
  return <MeterRows rows={tokenRows(meters, useGT(), useLocale())} />;
}

function MeterRows({ rows }: { readonly rows: ReadonlyArray<MeterRow> }) {
  return (
    <span className="grid grid-cols-[auto_auto] gap-x-4 gap-y-0.5 tabular-nums">
      {rows.map((row) => (
        <span key={row.label} className="contents">
          <span className="text-muted-foreground">{row.label}</span>
          <span className="text-end text-foreground">{row.value}</span>
        </span>
      ))}
    </span>
  );
}
