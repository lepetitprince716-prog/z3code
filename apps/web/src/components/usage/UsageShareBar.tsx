import { formatPercent, formatUsd } from "@t3tools/shared/usageFormat";
import { T, useLocale, useMessages, Var, type Msg } from "gt-react";
import { useId } from "react";

import { SharedTooltipTrigger } from "../ui/shared-tooltip";

export interface ShareSegment {
  readonly label: string | Msg;
  readonly value: number;
  readonly color: string;
}

/** One total split into parts, each named with its amount below. */
export function UsageShareBar({
  label,
  segments,
  format,
  premiumUsd,
}: {
  readonly label: string;
  readonly segments: readonly ShareSegment[];
  readonly format: (value: number) => string;
  /** What the faster speeds added to the cost. */
  readonly premiumUsd?: number;
}) {
  const m = useMessages();
  const locale = useLocale();
  const headingId = useId();
  const visible = segments.filter((segment) => segment.value > 0);
  const total = visible.reduce((sum, segment) => sum + segment.value, 0);
  if (total <= 0) return null;

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <h3 id={headingId} className="text-sm font-medium text-foreground">
          {label}
        </h3>
        {premiumUsd === undefined ? null : (
          <span className="text-xs text-secondary-label tabular-nums">
            <T>
              Fast modes added <Var>{formatUsd(premiumUsd, locale)}</Var>
            </T>
          </span>
        )}
      </div>
      {/* The list below carries every figure; the bar's tooltips are pointer-only. */}
      <div aria-hidden className="flex h-2 gap-0.5 overflow-hidden rounded-full">
        {visible.map((segment) => (
          <SharedTooltipTrigger
            key={m(segment.label)}
            render={
              <div
                className="h-full min-w-1"
                style={{ flex: `${segment.value} 1 0`, backgroundColor: segment.color }}
              />
            }
            label={
              <>
                {m(segment.label)} {format(segment.value)},{" "}
                {formatPercent(segment.value / total, undefined, locale)}
              </>
            }
          />
        ))}
      </div>
      <ul aria-labelledby={headingId} className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {visible.map((segment) => (
          <li key={m(segment.label)} className="flex items-center gap-1.5">
            <span
              aria-hidden
              className="size-2.5 rounded-sm"
              style={{ backgroundColor: segment.color }}
            />
            <span className="text-muted-foreground">{m(segment.label)}</span>{" "}
            <span className="text-foreground tabular-nums">{format(segment.value)}</span>
            <span className="sr-only">
              , {formatPercent(segment.value / total, undefined, locale)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
