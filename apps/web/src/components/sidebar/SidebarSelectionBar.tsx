import type { ContextMenuSource } from "@t3tools/contracts";
import { part, plural, useGT } from "gt-react";
import { EllipsisIcon, XIcon } from "lucide-react";

import { contextMenuSourceOf } from "../../contextMenuSource";
import { useThreadSelectionStore } from "../../threadSelectionStore";
import { Button } from "../ui/button";

// Escape belongs to whatever has focus: the list, or nothing after a click on empty space.
function attachEscape(bar: HTMLElement | null) {
  if (bar === null) return;
  const clear = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
    const { target } = event;
    if (!(target instanceof HTMLElement) || target instanceof HTMLInputElement) return;
    if (target !== document.body && !bar.parentElement?.contains(target)) return;
    event.preventDefault();
    useThreadSelectionStore.getState().clearSelection();
  };
  document.addEventListener("keydown", clear);
  return () => document.removeEventListener("keydown", clear);
}

/** How many threads are selected, what can be done with them, and the way out. */
export function SidebarSelectionBar({
  onOpenMenu,
}: {
  onOpenMenu: (position: { x: number; y: number }, source: ContextMenuSource) => void;
}) {
  const gt = useGT();
  const count = useThreadSelectionStore((state) => state.selectedThreadKeys.size);
  const clearSelection = useThreadSelectionStore((state) => state.clearSelection);
  if (count === 0) return null;
  return (
    <div
      ref={attachEscape}
      data-thread-selection-safe
      className="mx-(--sidebar-content-inset) flex h-9 shrink-0 items-center gap-0.5 rounded-lg bg-sidebar-row-active ps-(--sidebar-row-content-inset) pe-1 text-sm text-sidebar-foreground"
    >
      <span role="status" className="min-w-0 flex-1 truncate tabular-nums">
        {gt`${plural(
          { count },
          { one: part`${{ count }} selected`, other: part`${{ count }} selected` },
        )}`}
      </span>
      <Button
        size="icon-xs"
        variant="ghost-muted"
        aria-label={gt`Actions for selected threads`}
        onClick={(event) => {
          const { left, top } = event.currentTarget.getBoundingClientRect();
          onOpenMenu({ x: left, y: top }, contextMenuSourceOf(event));
        }}
      >
        <EllipsisIcon className="size-4" />
      </Button>
      <Button
        size="icon-xs"
        variant="ghost-muted"
        aria-label={gt`Clear selection`}
        onClick={clearSelection}
      >
        <XIcon className="size-4" />
      </Button>
    </div>
  );
}
