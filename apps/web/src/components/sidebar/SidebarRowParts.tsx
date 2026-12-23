import type { CSSProperties, ReactNode } from "react";

import type { SearchRange } from "@t3tools/shared/paletteSearch";

import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";
import { HighlightedSearchText } from "../ThreadSearchMatch";
import { Kbd } from "../ui/kbd";

/**
 * The size of a row in the thread list. The title takes 20px and every other line 16px with 2px
 * above it, at the 16px default; rem keeps the box in step with the interface font size. The list
 * item hints the same height, so revealing a thread lands exactly before the rows above it paint.
 */
export function sidebarRowBox(row: {
  readonly titleLines: 1 | 2;
  readonly otherLines: number;
  /** A long title may take a line more than `titleLines`. */
  readonly grows?: boolean | undefined;
}) {
  const height = `calc(${(20 * row.titleLines + 18 * row.otherLines) / 16}rem + 2 * var(--sidebar-row-pad))`;
  return {
    itemClassName: cn(
      "list-none py-0.5",
      row.otherLines === 0 && row.titleLines === 1
        ? "[--sidebar-row-pad:--spacing(1.5)] phone:[--sidebar-row-pad:--spacing(2.5)]"
        : "[--sidebar-row-pad:--spacing(2)]",
    ),
    itemStyle: { containIntrinsicSize: `auto ${height}` } satisfies CSSProperties,
    // Through a class, not an inline height: without the app's CSS, as in browser tests, the
    // contents would spill onto the next row.
    contentClassName: cn(
      "px-(--sidebar-row-content-inset) py-(--sidebar-row-pad)",
      row.grows ? "min-h-(--sidebar-row-height)" : "h-(--sidebar-row-height)",
    ),
    contentStyle: { "--sidebar-row-height": height } as CSSProperties,
  };
}

/**
 * The fill and focus ring every row of the thread list shares. Scrolled to, a row stops clear of
 * the 12px in which the list fades out at its edges.
 */
export function sidebarRowSurfaceClassName(row: {
  readonly filled: boolean;
  readonly lifted?: boolean | undefined;
}) {
  return cn(
    "group/sidebar-row relative w-full scroll-my-3 cursor-pointer overflow-hidden rounded-lg text-left outline-none select-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
    row.lifted
      ? "bg-popover shadow-popup"
      : row.filled
        ? "bg-sidebar-row-active"
        : "hover:bg-sidebar-row-hover",
  );
}

/** A thread's title: it stands out while it has news or is open, and steps back otherwise. */
export function SidebarRowTitle(props: {
  title: string;
  emphasized: boolean;
  open: boolean;
  /** Pulses while a new title is on its way. */
  regenerating?: boolean | undefined;
  wraps?: boolean | undefined;
  /** What a search found in the title. It then takes the lines it needs to show all of it. */
  matches?: ReadonlyArray<SearchRange> | undefined;
  dir?: "ltr" | "rtl" | "auto" | undefined;
  className?: string | undefined;
}) {
  const matches = props.matches ?? [];
  return (
    <span
      className={cn(
        "min-w-0 text-start text-sm",
        matches.length > 0
          ? "wrap-anywhere"
          : props.wraps && !props.regenerating
            ? "line-clamp-2 break-words whitespace-normal"
            : "truncate",
        props.emphasized ? "font-medium" : "font-normal",
        props.regenerating
          ? "text-sidebar-muted-foreground motion-safe:animate-status-pulse"
          : props.emphasized || props.open
            ? "text-sidebar-foreground"
            : "text-sidebar-muted-foreground group-hover/sidebar-row:text-sidebar-foreground group-focus-visible/sidebar-row:text-sidebar-foreground",
        props.className,
      )}
      dir={props.dir ?? textDirection(props.title)}
    >
      <HighlightedSearchText text={props.title} ranges={matches} />
    </span>
  );
}

/**
 * The end of a row. Its status gives way to the row's controls on hover and keyboard focus, so
 * they never cover the title. A jump hint stacks over either and keeps their width.
 */
export function SidebarRowSlot(props: {
  status: ReactNode;
  controls: ReactNode;
  /** The status is itself a control, so it stays beside the others. */
  keepsStatus?: boolean | undefined;
  /** A control's open menu takes the row's hover. */
  controlsHeld?: boolean | undefined;
  jumpLabel: string | null;
}) {
  const swaps = props.controls !== null && !props.keepsStatus;
  return (
    <span
      className={cn(
        "group/sidebar-slot relative -my-0.5 ml-auto flex h-5 shrink-0 items-center justify-end gap-1 text-xs",
        props.jumpLabel !== null &&
          "grid justify-items-end [&>*]:col-start-1 [&>*]:row-start-1 [&>:not([data-jump-hint])]:invisible",
      )}
    >
      <span
        className={cn(
          "flex items-center gap-1.5",
          swaps &&
            "group-any-hover/sidebar-row:pointer-events-none group-any-hover/sidebar-row:absolute group-any-hover/sidebar-row:right-0 group-any-hover/sidebar-row:opacity-0 group-has-[:focus-visible]/sidebar-slot:pointer-events-none group-has-[:focus-visible]/sidebar-slot:absolute group-has-[:focus-visible]/sidebar-slot:right-0 group-has-[:focus-visible]/sidebar-slot:opacity-0",
          swaps && props.controlsHeld && "pointer-events-none absolute right-0 opacity-0",
        )}
      >
        {props.status}
      </span>
      {props.controls === null ? null : (
        <span
          className={cn(
            // focus-visible, not focus: a click leaves its button focused, and the controls would stay.
            "-mr-1 flex items-center has-[:focus-visible]:pointer-events-auto has-[:focus-visible]:static has-[:focus-visible]:opacity-100 group-any-hover/sidebar-row:pointer-events-auto group-any-hover/sidebar-row:static group-any-hover/sidebar-row:opacity-100",
            props.controlsHeld ? "static" : "pointer-events-none absolute right-0 opacity-0",
          )}
        >
          {props.controls}
        </span>
      )}
      {props.jumpLabel === null ? null : (
        <Kbd aria-hidden data-jump-hint>
          {props.jumpLabel}
        </Kbd>
      )}
    </span>
  );
}
