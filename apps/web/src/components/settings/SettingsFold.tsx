import { T } from "gt-react";
import { ChevronRightIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import { useSettingsSearchTargetId } from "./settingsLayout";

/**
 * Folds rows most people never need at the end of a group. `targetIds` names the search targets
 * inside, so a search jump opens the fold before its row mounts.
 */
export function SettingsFold({
  title,
  summary,
  targetIds = [],
  defaultOpen = false,
  children,
}: {
  readonly title?: ReactNode;
  /** What is inside, in a few words. */
  readonly summary?: ReactNode;
  readonly targetIds?: ReadonlyArray<string>;
  readonly defaultOpen?: boolean;
  readonly children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const searchTargetId = useSettingsSearchTargetId();
  const [seenSearchTargetId, setSeenSearchTargetId] = useState<string | null>(null);
  if (seenSearchTargetId !== searchTargetId) {
    setSeenSearchTargetId(searchTargetId);
    if (searchTargetId !== null && targetIds.includes(searchTargetId)) setOpen(true);
  }

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger className="group flex min-h-11 w-full min-w-0 items-center gap-1.5 rounded-lg px-3 text-left text-sm text-muted-foreground outline-none transition-colors duration-120 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
        <span className="shrink-0">{title ?? <T>Advanced</T>}</span>
        <ChevronRightIcon
          aria-hidden
          className="size-3.5 shrink-0 transition-transform duration-120 group-data-panel-open:rotate-90 motion-reduce:transition-none"
        />
        {summary ? (
          <span className="ms-auto min-w-0 truncate text-xs text-secondary-label">{summary}</span>
        ) : null}
      </CollapsibleTrigger>
      <CollapsiblePanel>{children}</CollapsiblePanel>
    </Collapsible>
  );
}

/** A detail inside a row that few people open: a command, a raw message. */
export function SettingsFoldedText({
  summary,
  children,
}: {
  readonly summary: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <Collapsible>
      <CollapsibleTrigger className="group flex min-h-7 items-center gap-1 rounded-md text-xs text-muted-foreground outline-none transition-colors duration-120 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset pointer-coarse:min-h-11">
        {summary}
        <ChevronRightIcon
          aria-hidden
          className="size-3.5 shrink-0 transition-transform duration-120 group-data-panel-open:rotate-90 motion-reduce:transition-none"
        />
      </CollapsibleTrigger>
      <CollapsiblePanel>
        <div className="pb-1 text-xs wrap-anywhere text-muted-foreground select-text">
          {children}
        </div>
      </CollapsiblePanel>
    </Collapsible>
  );
}
