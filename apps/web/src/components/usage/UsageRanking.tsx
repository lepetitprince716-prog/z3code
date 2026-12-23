import { ChevronRightIcon } from "lucide-react";
import { plural, part, useGT } from "gt-react";
import { useId, useState } from "react";

import { cn } from "../../lib/utils";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { InlineButton } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import type { UsageRow } from "./usageView";

const FIRST_ROWS = 6;
const ROW_CLASS =
  "col-span-full grid h-8 grid-cols-subgrid items-center rounded-lg px-2 text-sm pointer-coarse:h-10 max-sm:h-10";

/** The largest entries first, each with a bar against the largest. */
export function UsageRanking({
  title,
  unit,
  rows,
  format,
  onOpen,
}: {
  readonly title: string;
  /** What the figures count. */
  readonly unit: string;
  readonly rows: readonly UsageRow[];
  readonly format: (value: number) => string;
  readonly onOpen?: ((key: string) => void) | undefined;
}) {
  const gt = useGT();
  const headingId = useId();
  const [showAll, setShowAll] = useState(false);
  if (rows.length === 0) return null;
  const peak = rows[0]?.value ?? 0;
  // A button that brings back a single row takes the room of that row.
  const more = rows.length > FIRST_ROWS + 1 ? rows.length - FIRST_ROWS : 0;
  const shown = showAll || more === 0 ? rows : rows.slice(0, FIRST_ROWS);
  return (
    <section aria-labelledby={headingId} className="flex min-w-0 flex-col gap-1">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <h2 id={headingId} className="font-semibold text-foreground">
          {title}
        </h2>
        <span className={cn("text-xs text-secondary-label", onOpen && "pe-5.5")}>{unit}</span>
      </div>
      <ul
        className={cn(
          "-mx-2 grid gap-x-3",
          onOpen === undefined
            ? "grid-cols-[minmax(0,3fr)_minmax(0,2fr)_auto]"
            : "grid-cols-[minmax(0,3fr)_minmax(0,2fr)_auto_auto]",
        )}
      >
        {shown.map((row) => {
          const cells = (
            <>
              <span className="flex min-w-0 items-center gap-2">
                {row.provider === undefined ? null : (
                  <ProviderInstanceIcon
                    driverKind={row.provider.driverKind}
                    displayName={row.provider.label}
                    iconClassName="size-4"
                  />
                )}
                <SharedTooltipTrigger
                  render={<span className="truncate text-foreground" />}
                  label={row.label}
                >
                  {row.label}
                </SharedTooltipTrigger>
                {row.context === undefined ? null : (
                  <span className="truncate text-xs text-secondary-label">{row.context}</span>
                )}
              </span>
              <span aria-hidden className="h-1.5">
                {row.value > 0 ? (
                  <span
                    className="block h-full min-w-1 rounded-e-full bg-muted-foreground"
                    style={{ width: `${(row.value / peak) * 100}%` }}
                  />
                ) : null}
              </span>
              <span
                className={cn(
                  "text-end tabular-nums",
                  row.note === undefined ? "text-foreground" : "text-secondary-label",
                )}
              >
                {row.note ?? format(row.value)}
              </span>
            </>
          );
          return (
            <li key={row.key} className="contents">
              {onOpen === undefined ? (
                <div className={ROW_CLASS}>{cells}</div>
              ) : (
                <button
                  type="button"
                  onClick={() => onOpen(row.key)}
                  className={cn(
                    ROW_CLASS,
                    "text-left outline-none transition-colors duration-120 hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  )}
                >
                  {cells}
                  <ChevronRightIcon aria-hidden className="-ms-1 size-3.5 text-secondary-label" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {more > 0 ? (
        <div className="text-xs">
          <InlineButton tone="muted" onClick={() => setShowAll(!showAll)}>
            {showAll
              ? gt`Show fewer`
              : gt`${plural(
                  { count: more },
                  {
                    one: part`Show ${{ count: more }} more`,
                    other: part`Show ${{ count: more }} more`,
                  },
                )}`}
          </InlineButton>
        </div>
      ) : null}
    </section>
  );
}
