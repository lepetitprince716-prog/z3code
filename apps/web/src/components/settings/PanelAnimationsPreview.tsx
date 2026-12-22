import { useGT } from "gt-react";
import { type CSSProperties, useState } from "react";

import { cn } from "~/lib/utils";

export function PanelAnimationsPreview({ durationMs }: { durationMs: number }) {
  const gt = useGT();
  const [panelsOpen, setPanelsOpen] = useState(true);
  const panelClass =
    "absolute transition-[translate,opacity] duration-(--preview-duration) ease-out motion-reduce:transition-none";

  return (
    <button
      type="button"
      aria-label={gt`Replay panel animation preview`}
      className="flex h-10 w-full cursor-pointer overflow-hidden rounded-lg border border-border bg-background p-1 shadow-xs/5 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background"
      onClick={() => setPanelsOpen((open) => !open)}
      style={{ "--preview-duration": `${durationMs}ms` } as CSSProperties}
    >
      <span aria-hidden className="relative flex-1 overflow-hidden rounded-md">
        <span className="absolute inset-x-6 top-1 flex flex-col gap-1">
          <span className="h-0.5 w-full rounded-full bg-muted-foreground/25" />
          <span className="h-0.5 w-4/5 rounded-full bg-muted-foreground/20" />
          <span className="h-0.5 w-3/5 rounded-full bg-muted-foreground/15" />
        </span>
        <span
          className={cn(
            panelClass,
            "inset-x-5 bottom-0 flex h-2 items-center border-t border-border/70 bg-foreground/5 px-2",
            !panelsOpen && "translate-y-1 opacity-0",
          )}
        >
          <span className="h-px w-2/3 rounded-full bg-muted-foreground/25" />
        </span>
        <span
          className={cn(
            panelClass,
            "inset-y-0 left-0 w-4 rounded-md bg-sidebar",
            !panelsOpen && "-translate-x-full",
          )}
        />
        <span
          className={cn(
            panelClass,
            "inset-y-0 right-0 w-5 rounded-md bg-muted",
            !panelsOpen && "translate-x-1 opacity-0",
          )}
        />
      </span>
    </button>
  );
}
