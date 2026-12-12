import {
  type EnvironmentId,
  type RunId,
  type ThreadId,
  type ThreadMeters,
  type TurnMeters,
  turnMeterRates,
} from "@t3tools/contracts";
import { formatPercent, formatTokens } from "@t3tools/shared/usageFormat";
import { useGT, useLocale } from "gt-react";

import { orchestrationEnvironment } from "../../state/orchestration";
import { useEnvironmentQuery } from "../../state/query";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { formatExactTokens, formatMeterSeconds, formatMeterSpeed } from "./meterFormat";

/** One run's tokens, cache hit rate, time to first token and output speed, below its answer. */
export function TurnMetersLine({
  environmentId,
  threadId,
  runId,
}: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly runId: RunId;
}) {
  const gt = useGT();
  const locale = useLocale();
  const query = useEnvironmentQuery<ThreadMeters, unknown>(
    orchestrationEnvironment.runMeters({ environmentId, input: { threadId, runId } }),
  );
  const meters = query.data?.meters;
  if (meters === undefined || meters.turns === 0) return null;
  const rates = turnMeterRates(meters);
  const parts = [
    meters.reportedTurns > 0
      ? gt({ context: "input tokens of one turn, e.g. 12K in" })`${{
          tokens: formatTokens(meters.inputTokens, locale),
        }} in`
      : null,
    rates.cacheHitRate === null
      ? null
      : gt`${{ rate: formatPercent(rates.cacheHitRate, 0, locale) }} cache hit`,
    meters.reportedTurns > 0
      ? gt({ context: "output tokens of one turn, e.g. 900 out" })`${{
          tokens: formatTokens(meters.outputTokens, locale),
        }} out`
      : null,
    rates.timeToFirstTokenMs === null
      ? null
      : gt`${{ seconds: formatMeterSeconds(rates.timeToFirstTokenMs, locale) }} s to first token`,
    rates.outputTokensPerSecond === null
      ? null
      : gt`${{ speed: formatMeterSpeed(rates.outputTokensPerSecond, locale) }} tokens/s`,
  ].filter((part) => part !== null);
  if (parts.length === 0) return null;
  return (
    <SharedTooltipTrigger
      render={<p className="mt-1 px-1 text-xs text-muted-foreground tabular-nums" />}
      label={meters.reportedTurns > 0 ? <MeterTokenBreakdown meters={meters} /> : parts.join(" · ")}
    >
      {parts.join(" · ")}
    </SharedTooltipTrigger>
  );
}

/** Exact token counts behind the rounded figures. */
export function MeterTokenBreakdown({ meters }: { readonly meters: TurnMeters }) {
  const gt = useGT();
  const locale = useLocale();
  const rows = [
    {
      label: gt({ context: "input tokens" })`Input`,
      tokens: meters.inputTokens,
    },
    meters.cacheReadTokens === undefined
      ? null
      : { label: gt`Cache read`, tokens: meters.cacheReadTokens },
    meters.cacheWriteTokens === undefined
      ? null
      : { label: gt`Cache write`, tokens: meters.cacheWriteTokens },
    { label: gt({ context: "output tokens" })`Output`, tokens: meters.outputTokens },
  ].filter((row) => row !== null);
  return (
    <span className="grid grid-cols-[auto_auto] gap-x-3 tabular-nums">
      {rows.map((row) => (
        <span key={row.label} className="contents">
          <span className="text-muted-foreground">{row.label}</span>
          <span className="text-end text-foreground">{formatExactTokens(row.tokens, locale)}</span>
        </span>
      ))}
    </span>
  );
}
