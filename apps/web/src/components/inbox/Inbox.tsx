import { useGT } from "gt-react";
import { useRef } from "react";
import { createPortal } from "react-dom";

import { PHONE_LAYOUT_QUERY, useMediaQuery } from "../../hooks/useMediaQuery";
import { Popover, PopoverPopup } from "../ui/popover";
import { PopupContainer } from "../ui/popup-container";
import { SharedTooltipProvider } from "../ui/shared-tooltip";
import { Sheet, SheetPopup } from "../ui/sheet";
import { InboxList } from "./InboxList";
import { closeInbox, isWaitingCount, useInboxStore } from "./inboxStore";

/** Everything that waits on the user, from every thread and workstation, settled in one place. */
export function Inbox() {
  const view = useInboxStore((state) => state.view);
  const isPhone = useMediaQuery(PHONE_LAYOUT_QUERY);
  if (view.kind === "window") return <InboxWindow target={view.target} />;
  const open = view.kind === "panel";
  return isPhone ? <InboxSheet open={open} /> : <InboxPanel open={open} />;
}

/** The first thing to settle, or the list itself when nothing waits. */
const firstEntry = (list: HTMLElement | null) =>
  list?.querySelector<HTMLElement>("[data-active]") ?? list;

function InboxPanel({ open }: { open: boolean }) {
  const gt = useGT();
  const anchor = useInboxStore((state) => state.anchor);
  const listRef = useRef<HTMLDivElement>(null);
  return (
    <Popover
      open={open}
      onOpenChange={(next, details) => {
        if (next) return;
        // The count closes it itself; closing here too would let the same press open it again.
        if (details.reason === "outside-press" && isWaitingCount(details.event.target)) {
          details.cancel();
          return;
        }
        closeInbox();
      }}
    >
      <PopoverPopup
        aria-label={gt`Your turn`}
        anchor={{ getBoundingClientRect: () => anchor }}
        align="end"
        collisionAvoidance={{ side: "none", align: "shift" }}
        sideOffset={6}
        padding="none"
        initialFocus={() => firstEntry(listRef.current)}
      >
        <div className="flex max-h-[min(70dvh,var(--available-height))] w-115 max-w-[calc(100vw-1rem)] flex-col">
          <InboxList listRef={listRef} surface="panel" />
        </div>
      </PopoverPopup>
    </Popover>
  );
}

function InboxSheet({ open }: { open: boolean }) {
  const gt = useGT();
  const listRef = useRef<HTMLDivElement>(null);
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) closeInbox();
      }}
    >
      <SheetPopup
        aria-label={gt`Your turn`}
        side="bottom"
        coversTitlebar
        initialFocus={() => firstEntry(listRef.current)}
        className="h-full"
      >
        <InboxList listRef={listRef} surface="sheet" />
      </SheetPopup>
    </Sheet>
  );
}

function InboxWindow({ target }: { target: Window }) {
  const { body } = target.document;
  const listRef = useRef<HTMLDivElement>(null);
  return createPortal(
    <PopupContainer value={body}>
      <SharedTooltipProvider>
        <div className="flex h-dvh flex-col bg-popover text-popover-foreground">
          <InboxList listRef={listRef} surface="window" />
        </div>
      </SharedTooltipProvider>
    </PopupContainer>,
    body,
  );
}
