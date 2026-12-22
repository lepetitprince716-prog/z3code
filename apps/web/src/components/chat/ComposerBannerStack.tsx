import { plural, part, useGT } from "gt-react";
import { ChevronDownIcon, ChevronUpIcon, XIcon } from "lucide-react";
import { useState, type ReactNode } from "react";

import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import { HELD_COMPOSER_SEND_BANNER_ID } from "./ComposerHeldSendBanner";
import { ComposerSurface, type ComposerShelfTone } from "./ComposerSurface";

export type ComposerBannerVariant = "default" | "error" | "info" | "warning";

export interface ComposerBannerStackItem {
  readonly id: string;
  readonly variant: ComposerBannerVariant;
  /** About the workstation itself, which comes before anything about this conversation. */
  readonly group?: "environment";
  readonly icon: ReactNode;
  readonly title: ReactNode;
  readonly description?: ReactNode;
  readonly children?: ReactNode;
  readonly actions?: ReactNode;
  readonly dismissLabel?: string;
  readonly onDismiss?: () => void;
}

const TONE: Record<ComposerBannerVariant, ComposerShelfTone> = {
  default: "neutral",
  info: "neutral",
  warning: "warning",
  error: "error",
};

const ROW_TONE: Record<ComposerBannerVariant, string> = {
  default: "bg-muted",
  info: "bg-muted",
  warning: "bg-warning-surface",
  error: "bg-error-surface",
};

const ICON_TONE: Record<ComposerBannerVariant, string> = {
  default: "text-muted-foreground",
  info: "text-muted-foreground",
  warning: "text-warning-foreground",
  error: "text-error-foreground",
};

function urgency(item: ComposerBannerStackItem): number {
  if (item.group === "environment") return 0;
  if (item.id === HELD_COMPOSER_SEND_BANNER_ID) return 1;
  if (item.variant === "error") return 2;
  return item.variant === "warning" ? 3 : 4;
}

/**
 * Notices about sending from this composer. The most urgent one shows; the others fold behind a
 * count. Detached, it is a card of its own, for a layout the notice must not push.
 */
export function ComposerBannerStack({
  items,
  detached = false,
}: {
  readonly items: ReadonlyArray<ComposerBannerStackItem>;
  readonly detached?: boolean;
}) {
  const gt = useGT();
  const [expanded, setExpanded] = useState(false);
  const ordered = items.toSorted((left, right) => urgency(left) - urgency(right));
  const shown = expanded ? ordered : ordered.slice(0, 1);
  const last = shown.at(-1);
  if (last === undefined) return null;
  const folded = ordered.length - 1;
  return (
    <ComposerSurface.Shelf
      tone={expanded ? "card" : TONE[last.variant]}
      detached={detached}
      data-composer-banner-stack="true"
      data-chat-composer-collapsed-controls="true"
      className="transition-opacity duration-160 ease-out motion-reduce:transition-none starting:opacity-0"
    >
      {shown.map((item, index) => (
        <Notice
          key={item.id}
          item={item}
          // One notice colours the whole shelf; several each colour their own row.
          className={expanded ? ROW_TONE[item.variant] : undefined}
          fold={
            index === 0 && folded > 0 ? (
              <Button
                size="xs"
                variant="ghost-muted"
                aria-expanded={expanded}
                onClick={() => setExpanded(!expanded)}
              >
                {expanded
                  ? gt`Show less`
                  : gt`${plural(
                      { count: folded },
                      {
                        one: part`${{ count: folded }} more notice`,
                        other: part`${{ count: folded }} more notices`,
                      },
                    )}`}
                {expanded ? <ChevronDownIcon /> : <ChevronUpIcon />}
              </Button>
            ) : null
          }
        />
      ))}
    </ComposerSurface.Shelf>
  );
}

function Notice({
  item,
  fold,
  className,
}: {
  readonly item: ComposerBannerStackItem;
  readonly fold: ReactNode;
  readonly className: string | undefined;
}) {
  const gt = useGT();
  return (
    <div
      role={item.variant === "error" || item.variant === "warning" ? "alert" : undefined}
      data-variant={item.variant}
      className={cn("px-4 py-2 text-sm", className)}
    >
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
        <span
          aria-hidden
          className={cn(
            "flex h-6 w-4 shrink-0 items-center justify-center [&>svg]:size-4",
            ICON_TONE[item.variant],
          )}
        >
          {item.icon}
        </span>
        <div className="max-h-24 min-w-0 flex-1 basis-40 overflow-y-auto py-0.5 text-muted-foreground wrap-anywhere">
          <span className="font-medium text-foreground">{item.title}</span>
          {item.description ? <> {item.description}</> : null}
        </div>
        <div className="ms-auto flex min-h-6 items-center gap-1 empty:hidden">
          {item.actions}
          {fold}
          {item.onDismiss ? (
            <Button
              size="icon-xs"
              variant="ghost-muted"
              aria-label={item.dismissLabel ?? gt`Dismiss warning`}
              onClick={item.onDismiss}
            >
              <XIcon />
            </Button>
          ) : null}
        </div>
      </div>
      {item.children ? (
        <div className="max-h-[40dvh] overflow-y-auto pt-1 pb-1 ps-7">{item.children}</div>
      ) : null}
    </div>
  );
}
