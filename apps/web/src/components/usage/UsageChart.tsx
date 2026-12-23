import { useState } from "react";
import { T, useGT } from "gt-react";

import { cn } from "../../lib/utils";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import type { UsageProviderRef } from "./usageProviders";
import type { UsagePeriods } from "./usageView";

const TICKS = 3;
const PERIOD_LABELS = 6;

export function niceScale(
  peak: number,
  minStep: number,
): { readonly max: number; readonly ticks: readonly number[] } {
  if (peak <= 0) return { max: minStep, ticks: [0] };
  const rawStep = peak / TICKS;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const normalized = rawStep / magnitude;
  const step = Math.max(
    (normalized > 5 ? 10 : normalized > 2 ? 5 : normalized > 1 ? 2 : 1) * magnitude,
    minStep,
  );
  const count = Math.ceil(peak / step - 1e-9);
  return { max: count * step, ticks: Array.from({ length: count + 1 }, (_, i) => i * step) };
}

/** Which periods are named under the axis: evenly spaced, and always the last one. */
export function labelledPeriods(count: number): readonly number[] {
  const step = count <= PERIOD_LABELS + 1 ? 1 : Math.ceil(count / PERIOD_LABELS);
  const labelled: number[] = [];
  for (let index = count - 1; index >= 0; index -= step) labelled.push(index);
  return labelled;
}

export interface UsageChartProps {
  readonly label: string;
  /** Bottom of the bar first. */
  readonly providers: readonly UsageProviderRef[];
  readonly tones: ReadonlyMap<string, string>;
  readonly periods: readonly string[];
  readonly values: UsagePeriods;
  readonly format: (value: number) => string;
  /** Names a line of the scale; the values are round, so this can be shorter than `format`. */
  readonly formatTick?: (value: number) => string;
  readonly formatPeriod: (period: string) => string;
  /** Names one period in the readout, where the axis around it gives no context. */
  readonly formatReadoutPeriod?: (period: string) => string;
  /** The smallest difference `format` can show. */
  readonly minStep: number;
}

/** One stacked bar for each day or hour. Point at it, or focus it and use the arrow keys, to read it. */
export function UsageChart({
  label,
  providers,
  tones,
  periods,
  values,
  format,
  formatTick = format,
  formatPeriod,
  formatReadoutPeriod = formatPeriod,
  minStep,
}: UsageChartProps) {
  const gt = useGT();
  const [active, setActive] = useState<number | null>(null);
  const columns = periods.map((period) => {
    const byProvider = values.get(period);
    const segments = providers.flatMap((provider) => {
      const value = byProvider?.get(provider.key) ?? 0;
      return value > 0 ? [{ provider, value }] : [];
    });
    return { period, segments, total: segments.reduce((sum, segment) => sum + segment.value, 0) };
  });
  const scale = niceScale(
    columns.reduce((peak, column) => Math.max(peak, column.total), 0),
    minStep,
  );
  const last = periods.length - 1;
  const readout = active === null ? undefined : columns[Math.min(active, last)];
  const readoutIndex = readout === undefined ? 0 : columns.indexOf(readout);
  const readoutText =
    readout === undefined
      ? label
      : [
          formatReadoutPeriod(readout.period),
          ...readout.segments.map(({ provider, value }) => `${provider.label} ${format(value)}`),
          ...(readout.segments.length === 1 ? [] : [`${gt`Total`} ${format(readout.total)}`]),
        ].join(", ");
  const left = (index: number) => `${(index / periods.length) * 100}%`;

  const pointAt = (event: React.PointerEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const index = Math.floor(((event.clientX - bounds.left) / bounds.width) * periods.length);
    setActive(Math.min(last, Math.max(0, index)));
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="relative h-48">
        {scale.ticks.map((tick) => (
          <div
            key={tick}
            aria-hidden
            className="absolute inset-x-0 flex h-0 items-center"
            style={{ bottom: `${(tick / scale.max) * 100}%` }}
          >
            <span className="h-px flex-1 bg-border" />
            <span className="w-12 text-right text-xs text-secondary-label tabular-nums">
              {tick === 0 ? "0" : formatTick(tick)}
            </span>
          </div>
        ))}
        <div
          role="slider"
          aria-label={label}
          aria-valuemin={1}
          aria-valuemax={periods.length}
          aria-valuenow={(active ?? last) + 1}
          aria-valuetext={readoutText}
          tabIndex={0}
          className="absolute inset-y-0 start-0 end-12 touch-pan-y rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          onPointerMove={pointAt}
          onPointerDown={pointAt}
          onPointerLeave={(event) => {
            if (event.pointerType !== "touch") setActive(null);
          }}
          onBlur={() => setActive(null)}
          onFocus={(event) => {
            if (event.currentTarget.matches(":focus-visible")) setActive(last);
          }}
          onKeyDown={(event) => {
            const from = active ?? last;
            const next = {
              ArrowLeft: from - 1,
              ArrowDown: from - 1,
              ArrowRight: from + 1,
              ArrowUp: from + 1,
              Home: 0,
              End: last,
            }[event.key];
            if (next === undefined) return;
            event.preventDefault();
            setActive(Math.min(last, Math.max(0, next)));
          }}
        >
          {readout === undefined ? null : (
            <div
              aria-hidden
              className="absolute inset-y-0 rounded-sm bg-accent"
              style={{ left: left(readoutIndex), width: left(1) }}
            />
          )}
          <div className="relative flex size-full items-end">
            {columns.map(({ period, segments, total }) => (
              <div
                key={period}
                className="flex h-full min-w-0 flex-1 items-end justify-center px-px"
              >
                {total > 0 ? (
                  <div
                    className="flex min-h-0.5 w-full max-w-6 flex-col-reverse gap-px overflow-hidden rounded-t-sm"
                    style={{ height: `${(total / scale.max) * 100}%` }}
                  >
                    {segments.map(({ provider, value }) => (
                      <div
                        key={provider.key}
                        className="min-h-px"
                        style={{ flex: `${value} 1 0`, backgroundColor: tones.get(provider.key) }}
                      />
                    ))}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
          {readout === undefined ? null : (
            <div
              aria-hidden
              className="pointer-events-none absolute top-0 z-10 flex w-max min-w-40 flex-col gap-1 rounded-lg border bg-popover px-3 py-2 text-xs shadow-popup"
              style={
                readoutIndex < periods.length / 2
                  ? { left: `calc(${left(readoutIndex + 1)} + 0.5rem)` }
                  : { right: `calc(100% - ${left(readoutIndex)} + 0.5rem)` }
              }
            >
              <span className="text-secondary-label">{formatReadoutPeriod(readout.period)}</span>
              {readout.segments.toReversed().map(({ provider, value }) => (
                <span key={provider.key} className="flex items-center gap-2">
                  <span
                    className="h-3 w-1 rounded-full"
                    style={{ backgroundColor: tones.get(provider.key) }}
                  />
                  <span className="text-muted-foreground">{provider.label}</span>
                  <span className="ms-auto ps-3 font-medium text-foreground tabular-nums">
                    {format(value)}
                  </span>
                </span>
              ))}
              {readout.segments.length === 1 ? null : (
                <span className="flex justify-between">
                  <span className="text-muted-foreground">
                    <T>Total</T>
                  </span>
                  <span className="ps-3 font-medium text-foreground tabular-nums">
                    {format(readout.total)}
                  </span>
                </span>
              )}
            </div>
          )}
        </div>
      </div>
      <div aria-hidden className="relative me-12 h-4 text-xs text-secondary-label tabular-nums">
        {labelledPeriods(periods.length).map((index, position) => (
          <span
            key={index}
            className={cn(
              "absolute -translate-x-1/2 whitespace-nowrap",
              position % 2 === 1 && "max-sm:hidden",
            )}
            style={{ left: left(index + 0.5) }}
          >
            {formatPeriod(periods[index] ?? "")}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Names the tones of the chart with each provider's total. A provider can be left out and put back. */
export function UsageLegend({
  providers,
  tones,
  hidden,
  valueOf,
  onToggle,
}: {
  readonly providers: readonly UsageProviderRef[];
  readonly tones: ReadonlyMap<string, string>;
  readonly hidden: ReadonlySet<string>;
  readonly valueOf: (provider: UsageProviderRef) => string;
  readonly onToggle: (provider: UsageProviderRef) => void;
}) {
  const gt = useGT();
  return (
    <div role="group" aria-label={gt`Agents in the chart`} className="-mx-2 flex flex-wrap gap-1">
      {providers.map((provider) => {
        const isHidden = hidden.has(provider.key);
        return (
          <SharedTooltipTrigger
            key={provider.key}
            render={
              <button
                type="button"
                aria-pressed={!isHidden}
                onClick={() => onToggle(provider)}
                className="flex h-7 items-center gap-2 rounded-md px-2 text-xs outline-none transition-colors duration-120 hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring pointer-coarse:h-10 max-sm:h-10"
              />
            }
            label={
              isHidden
                ? gt`Show ${{ provider: provider.label }}`
                : gt`Hide ${{ provider: provider.label }}`
            }
          >
            <span
              aria-hidden
              className={cn("size-2.5 rounded-sm", isHidden && "border border-input")}
              style={isHidden ? undefined : { backgroundColor: tones.get(provider.key) }}
            />
            <span className={isHidden ? "text-secondary-label line-through" : "text-foreground"}>
              {provider.label}
            </span>
            {isHidden ? null : (
              <span className="text-muted-foreground tabular-nums">{valueOf(provider)}</span>
            )}
          </SharedTooltipTrigger>
        );
      })}
    </div>
  );
}
