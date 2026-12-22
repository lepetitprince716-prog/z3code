import { T, useGT } from "gt-react";
import { ChevronDownIcon, ChevronUpIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "~/lib/utils";
import { Button } from "../ui/button";

/** One request in the card: a row when closed, its body and answers when open. */
export function YourTurnItem({
  open,
  onOpenChange,
  title,
  summary,
  meta,
  hideLabel,
  toggleProps,
  children,
  ...props
}: Omit<ComponentProps<"div">, "title"> & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  /** What tells this request from the others while it is closed. */
  summary: string;
  meta?: ReactNode;
  hideLabel?: string;
  toggleProps?: Record<`data-${string}`, string>;
  children: ReactNode;
}) {
  const gt = useGT();
  const dot = (
    <span
      aria-hidden
      className={cn(
        "size-2 shrink-0 rounded-full bg-attention",
        open && "mt-[calc((1lh-0.5rem)/2)]",
      )}
    />
  );
  const metaLine =
    meta === undefined ? null : (
      <span className="min-w-0 truncate text-muted-foreground text-xs tabular-nums">{meta}</span>
    );
  if (!open) {
    return (
      <div {...props}>
        <button
          type="button"
          aria-expanded={false}
          {...toggleProps}
          className="flex h-11 w-full cursor-pointer items-center gap-2.5 ps-4 pe-3 text-start text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:h-9"
          onClick={() => onOpenChange(true)}
        >
          {dot}
          <span className="shrink-0 font-medium text-foreground">{title}</span>
          <span className="min-w-0 flex-1 truncate text-muted-foreground">{summary}</span>
          <span className="flex max-w-2/5 shrink-0 empty:hidden">{metaLine}</span>
          <ChevronUpIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        </button>
      </div>
    );
  }
  return (
    <div {...props}>
      <div className="flex items-start gap-2.5 pt-3 ps-4 pe-3">
        <div className="flex min-w-0 flex-1 items-start gap-2.5 text-foreground text-prose">
          {dot}
          <div className="min-w-0 flex-1 font-medium wrap-anywhere">{title}</div>
        </div>
        <div className="flex h-6 max-w-1/2 shrink-0 items-center gap-1">
          {metaLine}
          <Button
            size="icon-xs"
            variant="ghost-muted"
            aria-label={hideLabel ?? gt`Hide request`}
            aria-expanded
            {...toggleProps}
            onClick={() => onOpenChange(false)}
          >
            <ChevronDownIcon />
          </Button>
        </div>
      </div>
      {children}
    </div>
  );
}

/** The open request's answers, one row on every width. */
export function YourTurnActions({ note, children }: { note?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-center gap-3 px-4 pt-3 pb-3 @max-[480px]/composer-surface:flex-col @max-[480px]/composer-surface:items-stretch">
      <span className="min-w-0 flex-1 text-muted-foreground text-xs empty:hidden">{note}</span>
      <div className="ms-auto flex min-w-0 items-stretch gap-2 @max-[480px]/composer-surface:ms-0">
        {children}
      </div>
    </div>
  );
}

export function RequestGone({ child = false }: { child?: boolean }) {
  return (
    <p className="text-warning-foreground text-sm">
      {child ? (
        <T>Provider process is gone. Interrupt or restart the child thread to respond.</T>
      ) : (
        <T>Provider process is gone. Interrupt or restart the run to respond.</T>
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
