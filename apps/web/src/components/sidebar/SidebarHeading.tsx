import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  mostUrgentThreadState,
  resolveThreadState,
  type ThreadState,
} from "@t3tools/client-runtime/state/thread-status";
import { ChevronDownIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

import { cn } from "~/lib/utils";
import { resolveThreadLastVisitedAt } from "../Sidebar.logic";
import { ThreadStateMark } from "../ThreadStateMark";

/** A heading in the thread list: a section, a thread group or a project folder. */
export function SidebarHeading({
  icon,
  label,
  state = null,
  note,
  count,
  expanded,
  highlighted = false,
  action,
  ...buttonProps
}: Omit<ComponentProps<"button">, "children" | "className" | "type" | "aria-expanded"> & {
  icon?: ReactNode;
  label: string;
  /** The most urgent state among the threads folded away under it. */
  state?: ThreadState | null;
  note?: ReactNode;
  count?: ReactNode;
  expanded: boolean;
  /** A dragged thread lands here, or its menu is open. */
  highlighted?: boolean | undefined;
  /** A button that takes the count's place on hover, and stands beside it on touch. */
  action?: ReactNode;
}) {
  return (
    <div className="group/sidebar-heading relative flex h-7 phone:h-10">
      <button
        {...buttonProps}
        type="button"
        tabIndex={-1}
        aria-expanded={expanded}
        className={cn(
          "flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg px-(--sidebar-row-content-inset) text-left text-xs font-medium outline-none hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          highlighted
            ? "bg-sidebar-row-active text-sidebar-foreground"
            : "text-sidebar-muted-foreground",
        )}
      >
        {icon}
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {state === null ? null : <ThreadStateMark state={state} labelled />}
        {note}
        {count === undefined && action === undefined ? null : (
          <span
            className={cn(
              "text-right font-normal text-secondary-label tabular-nums",
              action !== undefined &&
                "min-w-5 group-hover/sidebar-heading:invisible group-has-[[data-sidebar-action-for]:focus-visible]/sidebar-heading:invisible group-has-[[data-popup-open]]/sidebar-heading:invisible pointer-coarse:me-7 pointer-coarse:min-w-0",
            )}
          >
            {count}
          </span>
        )}
        <ChevronDownIcon
          aria-hidden
          className={cn(
            "size-3 shrink-0 text-icon-muted transition-transform duration-120 motion-reduce:transition-none",
            !expanded && "-rotate-90",
          )}
        />
      </button>
      {action === undefined ? null : (
        // Over the count, left of the chevron.
        <span className="absolute inset-y-0 right-7.5 flex items-center opacity-0 group-hover/sidebar-heading:opacity-100 has-[:focus-visible]:opacity-100 has-[[data-popup-open]]:opacity-100 pointer-coarse:opacity-100">
          {action}
        </span>
      )}
    </div>
  );
}

/** What a heading shows for the threads folded away under it. */
export function foldedThreadState(
  threads: ReadonlyArray<EnvironmentThreadShell>,
  localLastVisitedAtById: Readonly<Record<string, string>>,
): ThreadState | null {
  return mostUrgentThreadState(
    threads.map((thread) =>
      resolveThreadState({
        ...thread,
        lastVisitedAt: resolveThreadLastVisitedAt(
          thread.lastVisitedAt,
          localLastVisitedAtById[scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id))],
        ),
      }),
    ),
  );
}
