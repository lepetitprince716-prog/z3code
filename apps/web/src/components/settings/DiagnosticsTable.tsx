import type { ReactNode } from "react";

import { cn } from "../../lib/utils";
import { ScrollArea } from "../ui/scroll-area";

export interface DiagnosticsColumn {
  readonly key: string;
  readonly label: ReactNode;
  readonly numeric?: boolean;
  /** A width class; columns without one share the rest. */
  readonly width?: string;
}

export function DiagnosticsTable({
  columns,
  minWidth,
  empty,
  children,
}: {
  readonly columns: ReadonlyArray<DiagnosticsColumn>;
  readonly minWidth: string;
  /** Shown instead of rows; null when there are rows. */
  readonly empty: string | null;
  readonly children: ReactNode;
}) {
  if (empty !== null) {
    return <p className="px-3 py-3 text-sm text-muted-foreground sm:px-4">{empty}</p>;
  }
  return (
    <ScrollArea
      chainVerticalScroll
      scrollFade
      hideScrollbars
      className="max-h-[min(60vh,36rem)] w-full max-w-full"
    >
      <table className={cn("w-full table-fixed text-left text-xs", minWidth)}>
        <thead className="sticky top-0 z-10 border-b border-border bg-muted text-muted-foreground">
          <tr>
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                className={cn(
                  "px-2 py-2 font-medium first:ps-3 last:pe-3 sm:first:ps-4 sm:last:pe-4",
                  column.numeric && "text-end",
                  column.width,
                )}
              >
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">{children}</tbody>
      </table>
    </ScrollArea>
  );
}

export function DiagnosticsCell({
  numeric = false,
  strong = false,
  children,
}: {
  readonly numeric?: boolean;
  readonly strong?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <td
      className={cn(
        "truncate px-2 py-2 align-middle first:ps-3 last:pe-3 sm:first:ps-4 sm:last:pe-4",
        numeric && "text-end tabular-nums",
        strong ? "font-medium text-foreground" : "text-muted-foreground",
      )}
    >
      {children}
    </td>
  );
}

/** A label and its value on one line, for readings that are one number each. */
export function DiagnosticsReadings({ children }: { readonly children: ReactNode }) {
  return <dl className="m-0 py-1.5">{children}</dl>;
}

export function DiagnosticsReading({
  label,
  children,
}: {
  readonly label: string;
  readonly children: ReactNode;
}) {
  return (
    <div className="flex min-h-8 items-center justify-between gap-4 px-3 py-1 text-sm sm:px-4">
      <dt className="text-foreground">{label}</dt>
      <dd className="m-0 min-w-0 text-end [overflow-wrap:anywhere] text-muted-foreground tabular-nums">
        {children}
      </dd>
    </div>
  );
}
