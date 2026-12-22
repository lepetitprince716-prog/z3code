import { useAtomValue } from "@effect/atom-react";
import { part, plural, useGT } from "gt-react";

import { shortcutLabelForCommand } from "../../keybindings";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { toggleInbox, useInboxStore } from "../inbox/inboxStore";
import { ThreadStateMark } from "../ThreadStateMark";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { waitingThreadCountAtom } from "./waitingThreads";

/** How many threads wait on the user; a press lists them. Nothing while none does. */
export function WaitingCount() {
  const gt = useGT();
  const count = useAtomValue(waitingThreadCountAtom);
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const open = useInboxStore((state) => state.view.kind === "panel");
  if (count === 0) return null;
  const shortcut = shortcutLabelForCommand(keybindings, "inbox.toggle");
  const label = gt`${plural(
    { count },
    {
      one: part`${{ count }} thread needs you`,
      other: part`${{ count }} threads need you`,
    },
  )}`;
  return (
    <SharedTooltipTrigger
      side="bottom"
      render={
        <Button
          size="compact"
          variant="ghost-muted"
          aria-label={label}
          data-testid="waiting-count"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={toggleInbox}
        />
      }
      label={shortcut ? `${label} (${shortcut})` : label}
    >
      <ThreadStateMark state="approval" />
      <span className="tabular-nums">{count}</span>
    </SharedTooltipTrigger>
  );
}
