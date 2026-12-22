import type { ComponentProps, ReactNode } from "react";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";
import { TooltipPopup } from "./ui/tooltip";
import { cn } from "~/lib/utils";

const HOVER_CARD_CLASS_NAME = "max-w-80 text-left whitespace-normal";

export function ThreadHoverCardPopup({ className, ...props }: ComponentProps<typeof TooltipPopup>) {
  return (
    <TooltipPopup {...props} variant="card" className={cn(HOVER_CARD_CLASS_NAME, className)} />
  );
}

/** A thread hover card on `render`, drawn by the shared tooltip so a list of rows mounts none. */
export function ThreadHoverCardTrigger({
  card,
  side = "right",
  align = "start",
  sideOffset = 6,
  ...props
}: Omit<ComponentProps<typeof SharedTooltipTrigger>, "label" | "variant" | "className"> & {
  card: ReactNode;
}) {
  return (
    <SharedTooltipTrigger
      {...props}
      label={card}
      side={side}
      align={align}
      sideOffset={sideOffset}
      variant="card"
      className={HOVER_CARD_CLASS_NAME}
    />
  );
}

export function ThreadHoverCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="min-w-0 truncate text-sm leading-tight font-medium text-foreground">
        {title}
      </div>
      <div className="grid gap-1.5 text-xs text-muted-foreground">{children}</div>
    </div>
  );
}
