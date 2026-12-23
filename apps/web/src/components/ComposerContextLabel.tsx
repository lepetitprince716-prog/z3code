import type { ReactNode } from "react";

import { cn } from "../lib/utils";
import type { ContextStripLabelKind } from "./BranchToolbar.logic";
import { THREAD_DETAILS_PANEL_LABEL_CLASS } from "./chat/threadDetailsPanelStyles";

/** A place of work that can no longer change: the strip control's box without the control. */
export const COMPOSER_CONTEXT_FIXED_CLASS =
  "inline-flex h-7 min-w-0 items-center gap-1.5 px-2 text-muted-foreground text-sm pointer-coarse:h-10 [&_svg]:size-3.5 [&_svg]:shrink-0";

const LABEL_CLASS: Record<ContextStripLabelKind, string> = {
  note: "group-data-[compact~=note]/composer-context:max-w-0",
  place: "max-w-60 group-data-[compact~=place]/composer-context:max-w-0",
  branch: "max-w-60 group-data-[compact~=branch]/composer-context:max-w-0",
  permissions: "max-w-60 group-data-[compact~=permissions]/composer-context:max-w-0",
};

const TEXT_CLASS: Record<ContextStripLabelKind, string> = {
  note: "group-data-[compact~=note]/composer-context:opacity-0",
  place: "max-w-60 group-data-[compact~=place]/composer-context:opacity-0",
  branch: "max-w-60 group-data-[compact~=branch]/composer-context:opacity-0",
  permissions: "max-w-60 group-data-[compact~=permissions]/composer-context:opacity-0",
};

export function ComposerContextLabel({
  children,
  kind = "place",
  displayMode = "toolbar",
}: {
  children: ReactNode;
  /** Decides when a narrow strip leaves only the icon. */
  kind?: ContextStripLabelKind;
  displayMode?: "toolbar" | "panel";
}) {
  return (
    <span
      data-composer-label={kind}
      className={cn(
        "min-w-0",
        displayMode === "panel"
          ? "flex-1 overflow-x-clip overflow-y-visible text-left"
          : LABEL_CLASS[kind],
      )}
    >
      <span
        data-composer-label-motion
        className={cn(
          "block w-full min-w-0 truncate",
          THREAD_DETAILS_PANEL_LABEL_CLASS,
          displayMode === "toolbar" && [
            "transition-opacity duration-180 ease-drawer motion-reduce:transition-none",
            TEXT_CLASS[kind],
          ],
        )}
      >
        {children}
      </span>
    </span>
  );
}
