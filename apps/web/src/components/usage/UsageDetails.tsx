import {
  type TurnMeters,
  turnMeterRates,
  addTurnMeters,
  EMPTY_TURN_METERS,
} from "@t3tools/contracts";
import { formatPercent, formatTokens, formatUsd, formatCount } from "@t3tools/shared/usageFormat";
import type { MergedUsage } from "@t3tools/shared/usageMerge";
import { ChevronRightIcon } from "lucide-react";
import { T, useGT, useLocale } from "gt-react";
import type { ReactNode } from "react";

import { formatMeterSeconds, formatMeterSpeed } from "../meters/meterFormat";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import { ScrollArea } from "../ui/scroll-area";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";
import type { UsageProviderRef } from "./usageProviders";
import { UsageShareBar } from "./UsageShareBar";
import {
  cacheHitRate,
  costTypeSegments,
  speedCostSegments,
  tokenTypeSegments,
} from "./usageBreakdown";
import type { TurnUsage, UsagePeriods } from "./usageView";

/** The figures behind the chart. Nothing in it renders before it is opened. */
export function UsageDetails({ children }: { readonly children: ReactNode }) {
  return (
    <Collapsible>
      <CollapsibleTrigger className="group flex h-7 items-center gap-1 rounded-md text-sm font-semibold text-foreground outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring pointer-coarse:h-10 max-sm:h-10">
        <T context="heading of a fold with exact figures">Details</T>
        <ChevronRightIcon
          aria-hidden
          className="size-3.5 text-secondary-label transition-transform duration-120 group-data-panel-open:rotate-90"
        />
      </CollapsibleTrigger>
      <CollapsiblePanel>
        <div className="flex flex-col gap-8 pt-2">{children}</div>
      </CollapsiblePanel>
    </Collapsible>
  );
}

interface FigureColumn {
  readonly key: string;
  readonly label: string;
}

/** Rows of figures, newest first, with a column only for what some row has. */
function FigureTable({
  label,
  periodLabel,
  columns,
  rows,
  total,
}: {
  readonly label: string;
  readonly periodLabel: string;
  readonly columns: readonly FigureColumn[];
  readonly rows: readonly {
    readonly key: string;
    readonly label: string;
    readonly figures: Readonly<Record<string, string | null>>;
  }[];
  readonly total: Readonly<Record<string, string | null>>;
}) {
  const shown = columns.filter((column) => total[column.key] !== null);
  const figures = (values: Readonly<Record<string, string | null>>, isTotal = false) =>
    shown.map((column) => (
      <TableCell key={column.key} className="text-right">
        <span
          className={isTotal ? "font-medium tabular-nums" : "text-muted-foreground tabular-nums"}
        >
          {values[column.key]}
        </span>
      </TableCell>
    ));
  return (
    <ScrollArea scrollFade>
      {/* As wide as its columns, so that the fading area scrolls instead of the table. */}
      <div className="w-max min-w-full">
        <Table aria-label={label}>
          <TableHeader>
            <TableRow>
              <TableHead>{periodLabel}</TableHead>
              {shown.map((column) => (
                <TableHead key={column.key} className="text-right">
                  {column.label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell>
                <span className="font-medium">
                  <T>Total</T>
                </span>
              </TableCell>
              {figures(total, true)}
            </TableRow>
            {rows.map((row) => (
              <TableRow key={row.key}>
                <TableCell>{row.label}</TableCell>
                {figures(row.figures)}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </ScrollArea>
  );
}

/** Each day's turns: tokens, cache use, wait and speed, as far as agents reported them. */
export function TurnDetails({
  usage,
  canAsk,
  periodLabel,
  formatPeriod,
}: {
  readonly usage: TurnUsage;
  /** Whether the agents' own records, which do have tokens, still wait for permission. */
  readonly canAsk: boolean;
  readonly periodLabel: string;
  readonly formatPeriod: (period: string) => string;
}) {
  const gt = useGT();
  const locale = useLocale();
  const figures = (meters: TurnMeters) => {
    const rates = turnMeterRates(meters);
    const tokens = (value: number | undefined) =>
      meters.reportedTurns > 0 && value !== undefined ? formatTokens(value, locale) : null;
    return {
      turns: formatCount(meters.turns, locale),
      input: tokens(meters.inputTokens),
      output: tokens(meters.outputTokens),
      cacheRead: tokens(meters.cacheReadTokens),
      cacheWrite: tokens(meters.cacheWriteTokens),
      cacheHit:
        rates.cacheHitRate === null ? null : formatPercent(rates.cacheHitRate, undefined, locale),
      firstToken:
        rates.timeToFirstTokenMs === null
          ? null
          : gt`${{ seconds: formatMeterSeconds(rates.timeToFirstTokenMs, locale) }} s`,
      speed:
        rates.outputTokensPerSecond === null
          ? null
          : gt`${{ speed: formatMeterSpeed(rates.outputTokensPerSecond, locale) }} tokens/s`,
    };
  };
  return (
    <div className="flex flex-col gap-2">
      <FigureTable
        label={gt`Turns by day`}
        periodLabel={periodLabel}
        columns={[
          { key: "turns", label: gt`Turns` },
          { key: "input", label: gt({ context: "input tokens" })`Input` },
          { key: "output", label: gt({ context: "output tokens" })`Output` },
          { key: "cacheRead", label: gt`Cache read` },
          { key: "cacheWrite", label: gt`Cache write` },
          { key: "cacheHit", label: gt`Cache hit` },
          { key: "firstToken", label: gt`First token, average` },
          { key: "speed", label: gt`Output speed` },
        ]}
        rows={[...usage.periods]
          .toSorted(([left], [right]) => right.localeCompare(left))
          .map(([period, byProvider]) => ({
            key: period,
            label: formatPeriod(period),
            figures: figures([...byProvider.values()].reduce(addTurnMeters, EMPTY_TURN_METERS)),
          }))}
        total={figures(usage.total)}
      />
      {usage.total.reportedTurns === 0 && !canAsk ? (
        <p className="text-xs text-secondary-label">
          <T>These agents did not report tokens.</T>
        </p>
      ) : null}
    </div>
  );
}

function Fact({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <div className="flex items-baseline gap-1.5">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-foreground tabular-nums">{value}</dd>
    </div>
  );
}

/** What the tokens or the cost of the conversation records consist of, and each day by agent. */
export function TranscriptDetails({
  usage,
  metric,
  providers,
  periods,
  periodLabel,
  formatPeriod,
}: {
  readonly usage: MergedUsage;
  readonly metric: "tokens" | "cost";
  readonly providers: readonly UsageProviderRef[];
  readonly periods: UsagePeriods;
  readonly periodLabel: string;
  readonly formatPeriod: (period: string) => string;
}) {
  const gt = useGT();
  const locale = useLocale();
  const format = (value: number) =>
    metric === "tokens" ? formatTokens(value, locale) : formatUsd(value, locale);
  const figure = (value: number | undefined) =>
    value === undefined || value === 0 ? null : format(value);
  const hitRate = cacheHitRate({ tokens: usage });
  const savings = usage.costQuality.cacheSavingsUsd;
  const sum = (values: Iterable<number>) => [...values].reduce((total, value) => total + value, 0);
  return (
    <>
      <div className="grid gap-x-12 gap-y-6 md:grid-cols-2">
        <UsageShareBar
          label={metric === "tokens" ? gt`Tokens by type` : gt`Cost by type`}
          segments={
            metric === "tokens" ? tokenTypeSegments(usage) : costTypeSegments(usage.categoryCost)
          }
          format={format}
        />
        {metric === "cost" && usage.speedCost.fast + usage.speedCost.ultrafast > 0 ? (
          <UsageShareBar
            label={gt`Cost by speed`}
            segments={speedCostSegments(usage.speedCost)}
            format={format}
            premiumUsd={usage.speedCost.premium}
          />
        ) : null}
        <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs empty:hidden md:col-span-2">
          {hitRate === null ? null : (
            <Fact label={gt`Cache hit`} value={formatPercent(hitRate, undefined, locale)} />
          )}
          {savings > 0 ? (
            <Fact label={gt`Saved by the cache`} value={formatUsd(savings, locale)} />
          ) : null}
        </dl>
      </div>
      <FigureTable
        label={gt`Usage breakdown by time`}
        periodLabel={periodLabel}
        columns={[
          ...providers.map((provider) => ({ key: provider.key, label: provider.label })),
          ...(providers.length > 1 ? [{ key: "total", label: gt`Total` }] : []),
        ]}
        rows={[...periods]
          .toSorted(([left], [right]) => right.localeCompare(left))
          .map(([period, byProvider]) => ({
            key: period,
            label: formatPeriod(period),
            figures: {
              ...Object.fromEntries(providers.map(({ key }) => [key, figure(byProvider.get(key))])),
              total: figure(sum(byProvider.values())),
            },
          }))}
        total={{
          ...Object.fromEntries(
            providers.map(({ key }) => [
              key,
              figure(sum([...periods.values()].map((byProvider) => byProvider.get(key) ?? 0))),
            ]),
          ),
          total: figure(
            sum([...periods.values()].flatMap((byProvider) => [...byProvider.values()])),
          ),
        }}
      />
    </>
  );
}
