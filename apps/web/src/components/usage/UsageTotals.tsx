import type { UsageMetric } from "./usageShortcuts";

import { cn } from "../../lib/utils";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Skeleton } from "../ui/skeleton";

export interface UsageTotal {
  readonly metric: UsageMetric;
  readonly label: string;
  /** Null while it loads. */
  readonly value: string | null;
  /** Words in the place of a figure, such as what has to happen before there is one. */
  readonly isNote?: boolean;
  readonly shortcut: string | undefined;
}

/** The totals of the period. Choosing one shows it in the chart and the lists below. */
export function UsageTotals({
  label,
  totals,
  selected,
  stale,
  onSelect,
}: {
  readonly label: string;
  readonly totals: readonly UsageTotal[];
  readonly selected: UsageMetric;
  readonly stale: boolean;
  readonly onSelect: (metric: UsageMetric) => void;
}) {
  return (
    <div role="group" aria-label={label} className="-ms-2 flex min-w-0 gap-1 sm:-ms-3">
      {totals.map((total) => (
        <SharedTooltipTrigger
          key={total.metric}
          render={
            <button
              type="button"
              aria-pressed={total.metric === selected}
              onClick={() => onSelect(total.metric)}
              className="group flex min-w-0 flex-col items-start grow basis-0 rounded-lg px-2 py-2 text-left outline-none transition-colors duration-120 hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-pressed:bg-accent sm:min-w-32 sm:grow-0 sm:basis-auto sm:px-3"
            />
          }
          label={total.shortcut ?? null}
        >
          <span className="text-xs text-muted-foreground">{total.label}</span>
          {total.value === null ? (
            <span className="flex h-7 items-center">
              <Skeleton className="h-5 w-16" />
            </span>
          ) : total.isNote ? (
            <span className="flex min-h-7 items-center text-sm leading-snug text-secondary-label">
              {total.value}
            </span>
          ) : (
            <span
              className={cn(
                "text-lg font-semibold whitespace-nowrap text-muted-foreground transition-opacity sm:text-xl group-aria-pressed:text-foreground",
                stale && "opacity-50 delay-150",
              )}
            >
              {total.value}
            </span>
          )}
        </SharedTooltipTrigger>
      ))}
    </div>
  );
}
