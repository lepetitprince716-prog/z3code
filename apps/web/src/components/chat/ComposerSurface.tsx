import type { ComponentProps, ReactNode } from "react";

import { cn } from "~/lib/utils";

function Shell({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="composer-shell"
      className={cn(
        // The model and effort icons cut their overlaps out in the card's own colour.
        "@container/composer-surface group/composer-surface relative isolate mx-auto flex min-h-0 w-full max-w-(--chat-content-max-width) flex-col [--chat-composer-glass-surface:var(--card)]",
        className,
      )}
      {...props}
    />
  );
}

/** The one raised card. Its line darkens while the message box has focus. */
function Card({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="composer-host"
      className={cn(
        "relative z-10 shrink-0 rounded-2xl border border-border bg-card shadow-composer transition-colors duration-120 has-[[data-testid=composer-editor]:focus]:border-composer-focus",
        className,
      )}
      {...props}
    />
  );
}

const SHELF_TONE = {
  card: null,
  neutral: "bg-muted",
  warning: "bg-warning-surface",
  error: "bg-error-surface",
};

export type ComposerShelfTone = keyof typeof SHELF_TONE;

/**
 * Stands on the composer with its foot tucked under the card, so the two read as one object.
 * Detached, it is a card of its own.
 */
function Shelf({
  tone,
  detached = false,
  className,
  children,
  ...props
}: ComponentProps<"div"> & { tone: ComposerShelfTone; detached?: boolean; children: ReactNode }) {
  return (
    <div
      data-composer-banner-surface={detached ? "detached" : "attached"}
      className={cn(
        "flex shrink-0 flex-col overflow-clip border border-border bg-card shadow-composer transition-opacity duration-160 ease-out starting:opacity-0 motion-reduce:transition-none",
        detached ? "rounded-2xl" : "-mb-4 rounded-t-2xl border-b-0",
        className,
      )}
      {...props}
    >
      {/* Tones are translucent in some themes; the card under them hides the timeline. */}
      <div className={cn("flex min-h-0 flex-col", SHELF_TONE[tone], !detached && "pb-4")}>
        {children}
      </div>
    </div>
  );
}

/** A row under the card (environment, worktree, branch). */
function ContextStrip({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="composer-context-strip"
      className={cn(
        "group/composer-context relative flex w-full items-center gap-2 overflow-x-clip bg-background px-2 pt-2 text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

export const ComposerSurface = { Shell, Card, Shelf, ContextStrip };
