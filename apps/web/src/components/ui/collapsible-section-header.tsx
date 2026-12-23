import type { ComponentProps, ReactNode } from "react";
import { ChevronDownIcon } from "lucide-react";
import { cn } from "../../lib/utils";

const tones = {
  muted: "text-sidebar-muted-foreground",
  emphasized: "text-sidebar-foreground",
  target: "bg-sidebar-row-hover text-sidebar-foreground",
} as const;

export function CollapsibleSectionHeader({
  children,
  expanded,
  tone = "muted",
  variant = "default",
  accessory,
  ...buttonProps
}: Omit<ComponentProps<"button">, "className" | "style" | "aria-expanded"> & {
  expanded: boolean;
  tone?: keyof typeof tones;
  variant?: "default" | "panel";
  accessory?: ReactNode;
}) {
  return (
    <button
      {...buttonProps}
      type="button"
      aria-expanded={expanded}
      className={cn(
        "focus-ring flex h-8 w-full cursor-pointer items-center gap-2 rounded-lg text-left text-xs font-medium",
        variant === "panel" ? "ps-2 pe-2.5" : "px-2",
        tones[tone],
      )}
    >
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {accessory}
      <ChevronDownIcon
        aria-hidden
        className={cn("size-3.5 shrink-0 transition-transform", !expanded && "-rotate-90")}
      />
    </button>
  );
}

export function SectionHeaderStatus({ children }: { children: ReactNode }) {
  return (
    <span className="shrink-0 text-2xs leading-none text-destructive-foreground">{children}</span>
  );
}
