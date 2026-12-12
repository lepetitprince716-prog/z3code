import {
  type EnvironmentId,
  type ThreadId,
  type ThreadMeters,
  turnMeterRates,
} from "@t3tools/contracts";
import { formatBytes } from "@t3tools/shared/formatBytes";
import { formatPercent, formatTokens } from "@t3tools/shared/usageFormat";
import { plural, part, useGT, useLocale } from "gt-react";

import { orchestrationEnvironment } from "../../state/orchestration";
import { useEnvironmentQuery } from "../../state/query";
import { ThreadDetailsSection } from "../chat/ThreadDetailsSection";
import { UsageRow } from "../chat/ThreadDetailsUsage";
import { formatMeterSeconds, formatMeterSpeed } from "./meterFormat";
import { MeterTokenBreakdown } from "./TurnMetersLine";

/** The thread's meters summed over its turns, in the thread details card. */
export function ThreadMetersSection({
  environmentId,
  threadId,
}: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}) {
  const gt = useGT();
  const locale = useLocale();
  const query = useEnvironmentQuery<ThreadMeters, unknown>(
    orchestrationEnvironment.threadMeters({ environmentId, input: { threadId } }),
  );
  const data = query.data;
  if (data === null || data.meters.turns === 0) return null;
  const { meters, network } = data;
  const rates = turnMeterRates(meters);
  const turns = gt`${plural(
    { count: meters.turns },
    {
      one: part`Over ${{ count: meters.turns }} turn`,
      other: part`Over ${{ count: meters.turns }} turns`,
    },
  )}`;
  return (
    <ThreadDetailsSection
      headingId="thread-details-meters-heading"
      title={gt`Tokens and speed`}
      showHeading={false}
      data-thread-details-compact-rows
    >
      <div className="grid grid-cols-[auto_minmax(3rem,1fr)_auto] gap-x-3 text-xs">
        {meters.reportedTurns > 0 ? (
          <UsageRow
            label={gt`Tokens`}
            fill={null}
            tone={null}
            value={gt`${{ input: formatTokens(meters.inputTokens, locale) }} in · ${{
              output: formatTokens(meters.outputTokens, locale),
            }} out`}
            tooltip={
              <>
                <MeterTokenBreakdown meters={meters} />
                <span className="text-muted-foreground">{turns}</span>
              </>
            }
          />
        ) : null}
        {rates.cacheHitRate === null ? null : (
          <UsageRow
            label={gt`Cache hit`}
            fill={null}
            tone={null}
            value={formatPercent(rates.cacheHitRate, undefined, locale)}
            tooltip={<MeterTokenBreakdown meters={meters} />}
          />
        )}
        {rates.timeToFirstTokenMs === null ? null : (
          <UsageRow
            label={gt`First token`}
            fill={null}
            tone={null}
            value={gt`${{ seconds: formatMeterSeconds(rates.timeToFirstTokenMs, locale) }} s avg`}
            tooltip={
              <span className="text-foreground">
                {gt`${plural(
                  { count: meters.firstTokenTurns },
                  {
                    one: part`Mean wait for the first output, over ${{ count: meters.firstTokenTurns }} turn`,
                    other: part`Mean wait for the first output, over ${{ count: meters.firstTokenTurns }} turns`,
                  },
                )}`}
              </span>
            }
          />
        )}
        {rates.outputTokensPerSecond === null ? null : (
          <UsageRow
            label={gt`Output speed`}
            fill={null}
            tone={null}
            value={gt`${{ speed: formatMeterSpeed(rates.outputTokensPerSecond, locale) }} tokens/s`}
            tooltip={
              <span className="text-foreground">
                {gt`From the first output to the last, tool runs included`}
              </span>
            }
          />
        )}
        <UsageRow
          label={gt({ context: "bytes sent and received by the agent's processes" })`Network`}
          fill={null}
          tone={null}
          value={
            network === null
              ? gt`Unavailable`
              : gt`${{ sent: formatBytes(network.bytesSent) }} sent · ${{
                  received: formatBytes(network.bytesReceived),
                }} received`
          }
          tooltip={
            <span className="text-foreground">
              {network === null
                ? gt`No per-process counters are available for this session.`
                : gt`Sent and received by this session's live agent processes since they started.`}
            </span>
          }
        />
      </div>
    </ThreadDetailsSection>
  );
}
