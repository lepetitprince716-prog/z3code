import { X } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "~/lib/utils";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";

/** A tab in the right panel or the terminal: text, with a fill for the open one. */
export function panelTabClassName(active: boolean): string {
  return cn(
    "group/tab flex h-7 max-w-44 shrink-0 cursor-pointer items-center gap-1 rounded-md pr-2.5 pl-1.5 text-xs transition-colors duration-120 pointer-coarse:h-10 pointer-coarse:text-sm",
    active
      ? "bg-accent text-foreground"
      : "text-muted-foreground hover:bg-accent hover:text-foreground",
  );
}

interface PanelTabCloseButtonProps {
  children: ReactNode;
  label: string;
  onClick: () => void;
  tooltip?: string;
}

export function PanelTabCloseButton({
  children,
  label,
  onClick,
  tooltip,
}: PanelTabCloseButtonProps) {
  const button = (
    <button
      type="button"
      className="cursor-pointer group/close relative flex size-4 shrink-0 items-center justify-center rounded-sm outline-none after:absolute hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset pointer-coarse:size-5 pointer-coarse:after:-inset-2.5"
      aria-label={label}
      onClick={onClick}
    >
      <span className="relative flex size-3 items-center justify-center group-focus-visible/close:hidden pointer-fine:group-hover/tab:hidden pointer-coarse:group-data-[active-tab=true]/tab:hidden">
        {children}
      </span>
      <X className="hidden size-3 group-focus-visible/close:block pointer-coarse:size-4 pointer-fine:group-hover/tab:block pointer-coarse:group-data-[active-tab=true]/tab:block" />
    </button>
  );

  if (!tooltip) return button;

  return <SharedTooltipTrigger render={button} label={tooltip} />;
}
