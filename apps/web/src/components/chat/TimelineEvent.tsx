import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

import { cn } from "~/lib/utils";

/** One centred line for something that happened to the thread rather than in it. */
export function TimelineEvent(props: {
  readonly label: ReactNode;
  readonly detail?: ReactNode;
  readonly failed?: boolean;
  readonly icon?: LucideIcon;
  readonly actionLabel?: string | undefined;
  readonly disabled?: boolean;
  readonly onAction?: (() => void) | undefined;
}) {
  const Icon = props.icon;
  const content = (
    <>
      {Icon ? (
        <Icon aria-hidden className="me-1.5 inline-block size-3.5 shrink-0 align-[-0.2em]" />
      ) : null}
      <span className={props.onAction && !props.detail ? actionTextClassName : undefined}>
        {props.label}
      </span>
      {props.detail ? (
        <>
          {" "}
          <span className={cn("wrap-anywhere", props.onAction && actionTextClassName)}>
            {props.detail}
          </span>
        </>
      ) : null}
    </>
  );
  return (
    <div
      className={cn(
        "flex justify-center px-1 py-2 text-xs text-balance",
        props.failed ? "text-error-foreground" : "text-secondary-label",
      )}
    >
      {props.onAction ? (
        <button
          type="button"
          aria-label={props.actionLabel}
          disabled={props.disabled}
          onClick={props.onAction}
          className="group/event relative min-w-0 cursor-pointer rounded-sm px-1 text-center hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-default pointer-coarse:after:absolute pointer-coarse:after:-inset-3"
        >
          {content}
        </button>
      ) : (
        <p className="min-w-0 text-center">{content}</p>
      )}
    </div>
  );
}

const actionTextClassName =
  "underline decoration-input underline-offset-4 group-hover/event:decoration-current group-disabled/event:no-underline";
