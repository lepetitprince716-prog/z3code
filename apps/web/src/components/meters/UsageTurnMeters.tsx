import { useAtomValue } from "@effect/atom-react";
import {
  type DailyTurnMetersInput,
  type EnvironmentId,
  type TurnMeters,
  turnMeterRates,
} from "@t3tools/contracts";
import {
  formatCount,
  formatDayShort,
  formatPercent,
  formatTokens,
} from "@t3tools/shared/usageFormat";
import { T, useGT, useLocale } from "gt-react";

import { cn } from "../../lib/utils";
import { dailyTurnMetersAtom } from "../../state/meters";
import { formatMeterSeconds, formatMeterSpeed } from "./meterFormat";

/** Tokens, cache hit rate, time to first token and output speed of each day's turns. */
export function UsageTurnMeters({
  input,
  environmentIds,
}: {
  readonly input: DailyTurnMetersInput;
  readonly environmentIds: readonly EnvironmentId[];
}) {
  const gt = useGT();
  const { days, total, isPending, failed } = useAtomValue(
    dailyTurnMetersAtom(
      JSON.stringify({
        input: {
          sinceDay: input.sinceDay,
          untilDay: input.untilDay,
          timeZone: input.timeZone,
          sinceTime: input.sinceTime,
          untilTime: input.untilTime,
        },
        environmentIds,
      }),
    ),
  );
  return (
    <section aria-busy={isPending} className="mt-6 flex flex-col gap-3">
      <h2 className="text-sm font-medium text-foreground">
        <T>Turns by day</T>
      </h2>
      <div
        className="overflow-x-auto outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        role="region"
        aria-label={gt`Turns by day`}
        tabIndex={0}
      >
        <table className="w-full text-sm whitespace-nowrap">
          <thead>
            <tr className="border-b border-border text-right text-xs text-muted-foreground">
              <th className="py-2 pl-2 text-left font-normal">
                <T>Day</T>
              </th>
              <th className="py-2 pl-4 font-normal">
                <T>Turns</T>
              </th>
              <th className="py-2 pl-4 font-normal">
                <T context="input tokens">Input</T>
              </th>
              <th className="py-2 pl-4 font-normal">
                <T context="output tokens">Output</T>
              </th>
              <th className="py-2 pl-4 font-normal">
                <T>Cache read</T>
              </th>
              <th className="py-2 pl-4 font-normal">
                <T>Cache write</T>
              </th>
              <th className="py-2 pl-4 font-normal">
                <T>Cache hit</T>
              </th>
              <th className="py-2 pl-4 font-normal">
                <T>First token</T>
              </th>
              <th className="py-2 pr-2 pl-4 font-normal">
                <T>Output speed</T>
              </th>
            </tr>
          </thead>
          <tbody>
            {days.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-6 text-center text-muted-foreground">
                  {isPending ? <T>Loading…</T> : <T>No turns in this window.</T>}
                </td>
              </tr>
            ) : (
              <>
                {days.map(({ day, meters }) => (
                  <MeterRow key={day} label={day} meters={meters} isDay />
                ))}
                <MeterRow label={gt`Total`} meters={total} />
              </>
            )}
          </tbody>
        </table>
      </div>
      {failed > 0 ? (
        <p className="text-xs text-muted-foreground">
          <T>Some environments could not report their turns.</T>
        </p>
      ) : null}
    </section>
  );
}

function MeterRow({
  label,
  meters,
  isDay = false,
}: {
  readonly label: string;
  readonly meters: TurnMeters;
  readonly isDay?: boolean;
}) {
  const gt = useGT();
  const locale = useLocale();
  const rates = turnMeterRates(meters);
  const tokens = (value?: number) =>
    meters.reportedTurns > 0 && value !== undefined ? formatTokens(value, locale) : "-";
  return (
    <tr
      className={cn(
        "border-b border-border/50 text-right text-muted-foreground tabular-nums",
        !isDay && "font-medium text-foreground",
      )}
    >
      <td className="py-2 pl-2 text-left text-foreground">
        {isDay ? formatDayShort(label, locale) : label}
      </td>
      <td className="py-2 pl-4">{formatCount(meters.turns, locale)}</td>
      <td className="py-2 pl-4">{tokens(meters.inputTokens)}</td>
      <td className="py-2 pl-4">{tokens(meters.outputTokens)}</td>
      <td className="py-2 pl-4">{tokens(meters.cacheReadTokens)}</td>
      <td className="py-2 pl-4">{tokens(meters.cacheWriteTokens)}</td>
      <td className="py-2 pl-4">
        {rates.cacheHitRate === null ? "-" : formatPercent(rates.cacheHitRate, undefined, locale)}
      </td>
      <td className="py-2 pl-4">
        {rates.timeToFirstTokenMs === null
          ? "-"
          : gt`${{ seconds: formatMeterSeconds(rates.timeToFirstTokenMs, locale) }} s avg`}
      </td>
      <td className="py-2 pr-2 pl-4">
        {rates.outputTokensPerSecond === null
          ? "-"
          : gt`${{ speed: formatMeterSpeed(rates.outputTokensPerSecond, locale) }} tokens/s`}
      </td>
    </tr>
  );
}
