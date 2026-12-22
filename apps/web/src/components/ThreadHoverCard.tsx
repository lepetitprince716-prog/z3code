import type { ComponentProps, ReactNode } from "react";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";
import { TooltipPopup } from "./ui/tooltip";
import { cn } from "~/lib/utils";

const HOVER_CARD_CLASS_NAME = "max-w-80 text-left whitespace-normal";

export function ThreadHoverCardPopup({ className, ...props }: ComponentProps<typeof TooltipPopup>) {
  return (
    <TooltipPopup {...props} variant="glass" className={cn(HOVER_CARD_CLASS_NAME, className)} />
  );
}

/** A thread hover card on `render`, drawn by the shared tooltip so a list of rows mounts none. */
export function ThreadHoverCardTrigger({
  card,
  side = "right",
  align = "start",
  sideOffset = 4,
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
      variant="glass"
      pointerOnly
      className={HOVER_CARD_CLASS_NAME}
    />
  );
}

export function ThreadHoverCard({
  title,
  status,
  children,
}: {
  title: string;
  status?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 max-w-80 flex-col gap-2">
      <div className="line-clamp-3 min-w-0 text-sm font-medium wrap-break-word text-foreground">
        {title}
      </div>
      <div className="grid gap-1.5 text-xs text-muted-foreground">
        {status}
        {children}
      </div>
    </div>
  );
}

/** One fact on a hover card. Text cuts at the end; `wraps` shows a sentence whole. */
export function ThreadHoverCardLine({
  icon,
  children,
  wraps = false,
}: {
  icon: ReactNode;
  children: ReactNode;
  wraps?: boolean;
}) {
  return (
    <div className={cn("flex min-w-0 gap-2", wraps ? "items-start" : "items-center")}>
      <span className="flex size-3.5 shrink-0 items-center justify-center text-icon-muted [&_svg:not([class*='size-'])]:size-3.5">
        {icon}
      </span>
      <div className={cn("min-w-0", wraps ? "flex-1 wrap-break-word" : "truncate")}>{children}</div>
    </div>
  );
}
