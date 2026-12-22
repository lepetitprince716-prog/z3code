import { useAtomValue } from "@effect/atom-react";
import type { WaitingRow } from "@t3tools/client-runtime/state/waiting-items";
import { useRouter } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { PictureInPicture2Icon } from "lucide-react";
import { type KeyboardEvent, type RefObject, useEffect, useRef, useState } from "react";

import { resolveShortcutCommand, shortcutLabelForCommand } from "../../keybindings";
import { isElementOfAnyWindow } from "../../lib/ownerWindow";
import { cn } from "../../lib/utils";
import { useEnvironments } from "../../state/environments";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { openWaitingRows } from "../../state/threads";
import { openWaitingThread, waitingThreadCountAtom } from "../sidebar/waitingThreads";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { type InboxAnswerHandle, InboxEntry } from "./InboxEntry";
import { closeInbox, popOutInbox } from "./inboxStore";
import { canPopOut } from "./inboxWindow";

const ANSWER_CONTEXT = { approvalPending: true, composerEmpty: true, composerFocus: false };
/** How long "All done" stays before the panel closes by itself. */
const DONE_MS = 1_600;

const isTyping = (target: EventTarget) =>
  isElementOfAnyWindow(target) && target.closest("textarea") !== null;

function isInView(entry: Element, list: Element): boolean {
  const { top, bottom } = entry.getBoundingClientRect();
  const view = list.getBoundingClientRect();
  return Math.min(bottom, view.bottom) - Math.max(top, view.top) >= (bottom - top) / 2;
}

/**
 * One entry for each request, the longest waiting first. A settled entry keeps its place, and its
 * room while the pointer is over the list, so a second press never lands on another request.
 */
export function InboxList({
  listRef,
  surface,
}: {
  listRef: RefObject<HTMLDivElement | null>;
  surface: "panel" | "sheet" | "window";
}) {
  const gt = useGT();
  const router = useRouter();
  const [rowsAtom] = useState(openWaitingRows);
  const rows = useAtomValue(rowsAtom);
  const count = useAtomValue(waitingThreadCountAtom);
  const { environments } = useEnvironments();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const keyHints = {
    accept: shortcutLabelForCommand(keybindings, "approval.accept", { context: ANSWER_CONTEXT }),
    decline: shortcutLabelForCommand(keybindings, "approval.decline", { context: ANSWER_CONTEXT }),
  };
  const [chosen, setChosen] = useState<string | null>(null);
  const waiting = rows.filter((row) => row.outcome === null);
  const activeKey = nextWaitingKey(rows, chosen);
  const answerRef = useRef<InboxAnswerHandle>(null);
  /** The pointer is in use over the list. A key takes over until it moves again. */
  const [pointerInside, setPointerInside] = useState(false);
  /** Settled before the pointer came in, so already one line high. */
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const done = rows.length > 0 && waiting.length === 0 && count === 0;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a settled entry gives the focus it held to the next one
  useEffect(() => {
    const list = listRef.current;
    const focused = list?.ownerDocument.activeElement;
    if (!list || (focused !== list.ownerDocument.body && !list.contains(focused ?? null))) return;
    const entry = activeKey === null ? null : list.querySelector<HTMLElement>("[data-active]");
    if (entry?.contains(focused ?? null)) return;
    // Under the pointer the list stands still.
    (entry ?? list).focus({ preventScroll: pointerInside });
  }, [activeKey, listRef, pointerInside]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a timer closes the panel once everything is settled and nobody is in it
  useEffect(() => {
    const list = listRef.current;
    if (!done || surface === "window" || list === null) return;
    let timer: ReturnType<typeof setTimeout>;
    const closeSoon = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const { activeElement } = document;
        const inUse =
          (window.matchMedia("(hover: hover)").matches && list.matches(":hover")) ||
          (activeElement !== list && list.contains(activeElement));
        if (!inUse) closeInbox();
      }, DONE_MS);
    };
    closeSoon();
    list.addEventListener("pointerleave", closeSoon);
    return () => {
      clearTimeout(timer);
      list.removeEventListener("pointerleave", closeSoon);
    };
  }, [done, listRef, surface]);

  const openThread = (row: WaitingRow) => {
    if (surface === "window") window.focus();
    else closeInbox();
    openWaitingThread(router, row.item.thread);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || event.nativeEvent.isComposing) return;
    const typing = isTyping(event.target);
    const command = resolveShortcutCommand(event.nativeEvent, keybindings, {
      matchCommand: (candidate) =>
        candidate === "approval.accept" ||
        (candidate === "approval.decline" && !typing) ||
        (candidate === "inbox.toggle" && surface === "window"),
      context: ANSWER_CONTEXT,
    });
    const plain = !(event.metaKey || event.ctrlKey || event.altKey || event.shiftKey);
    if (command === "inbox.toggle") {
      event.currentTarget.ownerDocument.defaultView?.close();
    } else if (command !== null) {
      const entry = event.currentTarget.querySelector("[data-active]");
      // The keys answer only what is on screen.
      if (entry !== null && !isInView(entry, event.currentTarget)) {
        entry.scrollIntoView({ block: "nearest" });
      } else if (!event.repeat) {
        answerRef.current?.answer(command === "approval.accept" ? "accept" : "decline");
      }
    } else if (typing || !plain) {
      return;
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const index = waiting.findIndex((row) => row.key === activeKey);
      const next = waiting[index + (event.key === "ArrowDown" ? 1 : -1)];
      if (next) setChosen(next.key);
    } else if (/^[1-9]$/.test(event.key)) {
      if (event.repeat || answerRef.current?.choose(Number(event.key) - 1) !== true) return;
    } else if (
      event.key === "Enter" &&
      isElementOfAnyWindow(event.target) &&
      event.target.matches("[data-active]")
    ) {
      const row = rows.find((entry) => entry.key === activeKey);
      if (row && !event.repeat) openThread(row);
    } else {
      return;
    }
    setPointerInside(false);
    // Consumed even when nothing took it: the thread behind the panel hears the same keys.
    event.preventDefault();
    event.stopPropagation();
  };

  const holdPlaces = () => {
    if (pointerInside) return;
    setPointerInside(true);
    setFolded(new Set(rows.flatMap((row) => (row.outcome === null ? [] : [row.key]))));
  };

  return (
    <>
      <InboxHeader surface={surface} count={count} done={done} />
      <div
        ref={listRef}
        role="group"
        aria-label={gt`Your turn`}
        tabIndex={-1}
        className={cn(
          "flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto overscroll-contain px-2 outline-none [&>[data-entry]:has([data-unmeasured])~*]:invisible",
          surface === "sheet" ? "@container/composer-surface pb-safe" : "pb-2",
        )}
        onKeyDown={onKeyDown}
        onPointerMove={holdPlaces}
        onPointerDown={holdPlaces}
        onPointerLeave={(event) => {
          // A lifted finger is not gone: the next tap comes to the same place.
          if (event.pointerType !== "touch") setPointerInside(false);
        }}
      >
        {rows.length === 0 ? (
          <p className="px-4 pb-3 text-muted-foreground text-sm">
            <T>No thread is waiting for you.</T>
          </p>
        ) : null}
        {rows.map((row) => (
          <InboxEntry
            key={row.key}
            row={row}
            active={row.key === activeKey}
            folded={row.outcome !== null && (!pointerInside || folded.has(row.key))}
            environmentLabel={
              environments.length > 1
                ? (environments.find(
                    (entry) => entry.environmentId === row.item.thread.environmentId,
                  )?.label ?? null)
                : null
            }
            keyHints={keyHints}
            answerRef={answerRef}
            onActivate={() => setChosen(row.key)}
            onAnswer={() => setChosen(nextWaitingKey(rows, row.key, true))}
            onOpenThread={() => openThread(row)}
          />
        ))}
      </div>
    </>
  );
}

/** The entry with the keyboard: `from` while it waits, then the next one that does. */
function nextWaitingKey(
  rows: ReadonlyArray<WaitingRow>,
  from: string | null,
  after = false,
): string | null {
  const start = Math.max(
    rows.findIndex((row) => row.key === from),
    0,
  );
  const order = [...rows.slice(start), ...rows.slice(0, start)];
  return (
    (after ? order.slice(1) : order).find((row) => row.outcome === null)?.key ??
    (after ? from : null)
  );
}

function InboxHeader({
  surface,
  count,
  done,
}: {
  surface: "panel" | "sheet" | "window";
  count: number;
  done: boolean;
}) {
  const gt = useGT();
  return (
    <div
      className={cn(
        "flex shrink-0 items-center gap-2 ps-6 pe-2",
        surface === "sheet" ? "h-15" : "h-11",
      )}
    >
      {/* The lamp goes out with the last request. */}
      <span
        aria-hidden
        className={cn(
          "size-2 shrink-0 rounded-full transition-colors duration-500",
          count > 0 ? "bg-attention" : "bg-border",
        )}
      />
      <h2 className="min-w-0 flex-1 truncate font-medium text-sm">
        {done ? <T>All done</T> : <T>Your turn</T>}
        {count > 0 ? (
          <span className="ms-2 font-normal text-secondary-label tabular-nums">{count}</span>
        ) : null}
      </h2>
      <span role="status" className="sr-only">
        {done ? <T>All done</T> : null}
      </span>
      {surface === "panel" && canPopOut() ? (
        <SharedTooltipTrigger
          side="bottom"
          label={gt`Pop out`}
          render={
            <Button
              size="icon-sm"
              variant="ghost-muted"
              aria-label={gt`Pop out`}
              onClick={() => void popOutInbox(gt`Your turn`)}
            />
          }
        >
          <PictureInPicture2Icon />
        </SharedTooltipTrigger>
      ) : null}
    </div>
  );
}
