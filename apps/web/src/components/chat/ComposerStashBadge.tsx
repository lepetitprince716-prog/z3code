import { useGT } from "gt-react";
import { BookmarkIcon } from "lucide-react";
import { memo } from "react";

import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

export const ComposerStashBadge = memo(function ComposerStashBadge(props: {
  count: number;
  menuOpen: boolean;
  onToggleMenu: () => void;
}) {
  const gt = useGT();
  if (props.count === 0) return null;
  return (
    <SharedTooltipTrigger
      label={gt({ context: "noun, saved prompts set aside for later" })`Stash`}
      render={
        <Button
          size="sm"
          variant="ghost-muted"
          data-prompt-stash-badge="true"
          aria-label={gt`Stashed prompts: ${{ count: props.count }}. Open stash.`}
          aria-expanded={props.menuOpen}
          onPointerDown={(event) => event.preventDefault()}
          onClick={props.onToggleMenu}
        />
      }
    >
      <BookmarkIcon aria-hidden />
      <span className="tabular-nums">{props.count}</span>
    </SharedTooltipTrigger>
  );
});
