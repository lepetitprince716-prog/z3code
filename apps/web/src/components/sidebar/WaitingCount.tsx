import { useAtomValue } from "@effect/atom-react";
import { useRouter } from "@tanstack/react-router";
import { part, plural, useGT } from "gt-react";

import { shortcutLabelForCommand } from "../../keybindings";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { ThreadStateMark } from "../ThreadStateMark";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { useSidebarMobile } from "../ui/sidebar";
import { openNextWaitingThread, waitingThreadCountAtom } from "./waitingThreads";

/** How many threads wait on the user; a press opens the next one. Nothing while none does. */
export function WaitingCount() {
  const gt = useGT();
  const router = useRouter();
  const count = useAtomValue(waitingThreadCountAtom);
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const { isMobile, setOpenMobile } = useSidebarMobile();
  if (count === 0) return null;
  const shortcut = shortcutLabelForCommand(keybindings, "thread.nextWaiting");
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
          onClick={() => {
            if (isMobile) setOpenMobile(false);
            openNextWaitingThread(router);
          }}
        />
      }
      label={shortcut ? `${label} (${shortcut})` : label}
    >
      <ThreadStateMark state="approval" />
      <span className="tabular-nums">{count}</span>
    </SharedTooltipTrigger>
  );
}
