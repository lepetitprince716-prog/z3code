import { useGT } from "gt-react";
import { type CSSProperties, useState } from "react";

import { cn } from "~/lib/utils";

export function PanelAnimationsPreview({ durationMs }: { durationMs: number }) {
  const gt = useGT();
  const [panelsOpen, setPanelsOpen] = useState(true);
  const transitionClass =
    "transition-[width,height] duration-(--preview-duration) ease-out motion-reduce:transition-none";

  return (
    <button
      type="button"
      aria-label={gt`Replay panel animation preview`}
      className="flex h-10 w-24 shrink-0 cursor-pointer overflow-hidden rounded-lg bg-background p-1 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      onClick={() => setPanelsOpen((open) => !open)}
      style={{ "--preview-duration": `${durationMs}ms` } as CSSProperties}
    >
      <span
        aria-hidden
        className={cn(
          "h-full shrink-0 overflow-hidden rounded-md bg-sidebar",
          transitionClass,
          panelsOpen ? "w-4" : "w-0",
        )}
      />
      <span aria-hidden className="flex min-w-0 flex-1 flex-col px-1">
        <span className="flex min-h-0 flex-1 flex-col gap-1 pt-1">
          <span className="h-0.5 w-full rounded-full bg-border" />
          <span className="h-0.5 w-4/5 rounded-full bg-border" />
          <span className="h-0.5 w-3/5 rounded-full bg-border" />
        </span>
        <span
          className={cn(
            "flex shrink-0 items-center overflow-hidden bg-muted px-2",
            transitionClass,
            panelsOpen ? "h-2" : "h-0",
          )}
        >
          <span className="h-px w-2/3 rounded-full bg-border" />
        </span>
      </span>
      <span
        aria-hidden
        className={cn(
          "h-full shrink-0 overflow-hidden rounded-md bg-muted",
          transitionClass,
          panelsOpen ? "w-5" : "w-0",
        )}
      />
    </button>
  );
}
