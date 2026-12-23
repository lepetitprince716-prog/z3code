import type { OrchestrationV2TurnItem } from "@t3tools/contracts";
import { msg, useMessages, type Msg } from "gt-react";
import { cn } from "~/lib/utils";
import { type TimestampFormat } from "@t3tools/contracts/settings";
import { formatChatTimestampTooltip, formatDayAwareTimestamp } from "../../timestampFormat";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

export const MESSAGE_HEADING_LEVEL = 2;

export function MessageAuthorHeading({ children }: { children: string }) {
  return <h2 className="sr-only select-none">{children}</h2>;
}

const MESSAGE_STATUS_WORDS: Partial<
  Record<OrchestrationV2TurnItem["status"], { word: string | Msg; failed: boolean }>
> = {
  failed: { word: msg({ context: "status of a message" })`Failed`, failed: true },
  interrupted: { word: msg({ context: "status of a message" })`Stopped`, failed: false },
  cancelled: { word: msg({ context: "status of a message" })`Stopped`, failed: false },
};

/** How a message ended, when it did not simply complete. */
export function MessageStatus({
  status,
  className,
}: {
  status: OrchestrationV2TurnItem["status"] | undefined;
  className?: string;
}) {
  const m = useMessages();
  const words = status && MESSAGE_STATUS_WORDS[status];
  if (!words) return null;
  return (
    <p
      className={cn(
        "text-xs",
        words.failed ? "text-error-foreground" : "text-secondary-label",
        className,
      )}
    >
      {m(words.word)}
    </p>
  );
}

export function TimelineRowTimestamp({
  createdAt,
  timestampFormat,
  className,
  alwaysVisible = false,
}: {
  createdAt: string;
  timestampFormat: TimestampFormat;
  className?: string;
  alwaysVisible?: boolean;
}) {
  const m = useMessages();
  return (
    <SharedTooltipTrigger
      holdPositionOnExit={!alwaysVisible}
      render={
        <span
          className={cn(
            "shrink-0 whitespace-nowrap text-secondary-label text-xs tabular-nums",
            !alwaysVisible &&
              "pointer-events-none opacity-0 transition-opacity duration-120 group-hover/timeline-row:pointer-events-auto group-hover/timeline-row:opacity-100 group-focus-within/timeline-row:pointer-events-auto group-focus-within/timeline-row:opacity-100 pointer-coarse:hidden",
            className,
          )}
        />
      }
      label={formatChatTimestampTooltip(createdAt, timestampFormat, m)}
    >
      {formatDayAwareTimestamp(createdAt, timestampFormat, undefined, undefined, m)}
    </SharedTooltipTrigger>
  );
}

/** Beside the words that say what is running. It takes the place the fold's chevron has afterwards. */
export function RunningDot() {
  return (
    <span
      aria-hidden
      className="size-1.5 shrink-0 rounded-full bg-running motion-safe:animate-status-pulse"
    />
  );
}
