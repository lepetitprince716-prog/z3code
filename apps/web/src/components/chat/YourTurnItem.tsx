import {
  FULL_ACCESS_OVERRIDE_QUESTION,
  fullAccessOverrideExplanation,
} from "@t3tools/client-runtime/state/thread-requests";
import type { ProviderApprovalFullAccessOverride } from "@t3tools/contracts";
import { T, useGT, useMessages } from "gt-react";
import { ChevronDownIcon, ChevronUpIcon } from "lucide-react";
import { type ComponentProps, type FocusEvent, type ReactNode, useRef } from "react";
import { cn } from "~/lib/utils";
import { Button, InlineButton } from "../ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { ScrollArea } from "../ui/scroll-area";

/**
 * One request in the card: a row when closed, its body and answers when open. The parts of an open
 * one are items of the card's column, where only the body gives way, so the answers stay in reach.
 */
export function YourTurnItem({
  open,
  onOpenChange,
  label,
  title,
  summary,
  summaryIsCode = false,
  meta,
  hideLabel,
  toggleProps,
  actions,
  children,
  ...props
}: Omit<ComponentProps<"div">, "title"> & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Stands over a title that needs the full width. */
  label?: ReactNode;
  title: ReactNode;
  /** What tells this request from the others while it is closed. */
  summary: string;
  summaryIsCode?: boolean;
  meta?: ReactNode;
  hideLabel?: string;
  toggleProps?: Record<`data-${string}`, string>;
  actions: ReactNode;
  children: ReactNode;
}) {
  const gt = useGT();
  const toggled = useRef(false);
  const toggle = () => {
    toggled.current = true;
    onOpenChange(!open);
  };
  /** The pressed toggle is gone, so what took its place gets the focus. */
  const takeFocus = (element: HTMLElement | null) => {
    if (!element || !toggled.current) return;
    toggled.current = false;
    (element.querySelector<HTMLElement>("[data-workspace-focus-default]") ?? element).focus();
  };
  /** Focus sent to the first option from elsewhere leaves a long question at its start. */
  const keepPlace = (event: FocusEvent<HTMLDivElement>) => {
    const { target, relatedTarget } = event;
    if (
      !target.matches("[data-workspace-focus-default]") ||
      target.closest("[data-your-turn-card]")?.contains(relatedTarget)
    )
      return;
    const viewport = target.closest('[data-slot="scroll-area-viewport"]')!;
    const { scrollTop } = viewport;
    queueMicrotask(() => {
      viewport.scrollTop = scrollTop;
    });
  };
  const dot = <span aria-hidden className="size-2 shrink-0 rounded-full bg-attention" />;
  const metaLine =
    meta === undefined ? null : (
      <span className="min-w-0 truncate text-muted-foreground text-xs tabular-nums">{meta}</span>
    );
  if (!open) {
    return (
      <div {...props} className="shrink-0 px-1 first:pt-1 last:pb-1">
        <button
          ref={takeFocus}
          type="button"
          aria-expanded={false}
          {...toggleProps}
          className="focus-ring flex h-11 w-full cursor-pointer items-center gap-2.5 rounded-lg ps-3 pe-2 text-start text-sm hover:bg-accent sm:h-9 sm:pointer-coarse:h-10"
          onClick={toggle}
        >
          {dot}
          <span className="shrink-0 font-medium text-foreground">{title}</span>
          <span
            className={cn(
              "min-w-0 flex-1 truncate text-muted-foreground",
              summaryIsCode && "font-mono text-xs",
            )}
          >
            {summary}
          </span>
          <span className="flex max-w-2/5 shrink-0 empty:hidden">{metaLine}</span>
          <span
            aria-hidden
            className="flex size-7 shrink-0 items-center justify-center text-muted-foreground sm:size-6"
          >
            <ChevronUpIcon className="size-4 sm:size-3.5" />
          </span>
        </button>
      </div>
    );
  }
  const heading = (
    <div className="font-medium text-foreground text-prose wrap-anywhere">{title}</div>
  );
  return (
    <div {...props} className="contents first:rounded-t-2xl">
      <ScrollArea
        scrollFade
        observeContent
        className="flex h-auto min-h-10 flex-col has-data-approval-detail:min-h-20 has-data-question-option:min-h-20"
      >
        <div ref={takeFocus} tabIndex={-1} className="outline-none" onFocus={keepPlace}>
          <div className="flex items-start gap-2.5 ps-4 pe-3 pt-3">
            <span className="flex h-6 items-center">{dot}</span>
            <div className="min-w-0 flex-1">
              {label ? (
                <div className="truncate text-muted-foreground text-xs leading-6">{label}</div>
              ) : (
                heading
              )}
            </div>
            <div className="flex h-6 max-w-1/2 shrink-0 items-center gap-1">
              {metaLine}
              <Button
                size="icon-xs"
                variant="ghost-muted"
                aria-label={hideLabel ?? gt`Hide request`}
                aria-expanded
                {...toggleProps}
                onClick={toggle}
              >
                <ChevronDownIcon />
              </Button>
            </div>
          </div>
          {label ? <div className="ps-8.5 pe-4">{heading}</div> : null}
          {children}
        </div>
      </ScrollArea>
      {actions}
    </div>
  );
}

/** The open request's answers, one row on every width. */
export function YourTurnActions({ note, children }: { note?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex shrink-0 items-center gap-3 px-4 py-3 @max-[480px]/composer-surface:flex-col @max-[480px]/composer-surface:items-stretch">
      <span className="min-w-0 flex-1 text-muted-foreground text-xs empty:hidden">{note}</span>
      <div className="ms-auto flex min-w-0 items-stretch gap-2 @max-[480px]/composer-surface:ms-0">
        {children}
      </div>
    </div>
  );
}

/** Why an agent with full access still asks. */
export function WhyAsked({ override }: { override: ProviderApprovalFullAccessOverride }) {
  const m = useMessages();
  return (
    <Popover>
      <PopoverTrigger openOnHover render={<InlineButton tone="muted" />}>
        <span className="text-sm">{m(FULL_ACCESS_OVERRIDE_QUESTION)}</span>
      </PopoverTrigger>
      <PopoverPopup
        aria-label={m(FULL_ACCESS_OVERRIDE_QUESTION)}
        tooltipStyle
        side="top"
        className="max-w-[min(22rem,calc(100vw-2rem))] whitespace-normal"
      >
        {fullAccessOverrideExplanation(override, m)}
      </PopoverPopup>
    </Popover>
  );
}

export function RequestGone({ child = false }: { child?: boolean }) {
  return (
    <p className="text-warning-foreground text-sm">
      {child ? (
        <T>The agent process is gone. Stop or restart this subagent to respond.</T>
      ) : (
        <T>The agent process is gone. Stop or restart the turn to respond.</T>
      )}
    </p>
  );
}

export function RequestError({ error }: { error: string | null }) {
  return error === null ? null : (
    <p role="alert" className="text-error-foreground text-sm wrap-anywhere">
      {error}
    </p>
  );
}
