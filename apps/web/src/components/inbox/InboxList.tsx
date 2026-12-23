import { useAtomValue } from "@effect/atom-react";
import type { WaitingRow } from "@t3tools/client-runtime/state/waiting-items";
import { useRouter } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { PictureInPicture2Icon } from "lucide-react";
import {
  type RefObject,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { resolveShortcutCommand, shortcutLabelForCommand } from "../../keybindings";
import { isElementOfAnyWindow } from "../../lib/ownerWindow";
import { observeResize } from "../../lib/observeResize";
import { cn } from "../../lib/utils";
import { useEnvironments } from "../../state/environments";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { openWaitingRows } from "../../state/threads";
import { openWaitingThread, waitingThreadCountAtom } from "../sidebar/waitingThreads";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { type InboxAnswerHandle, InboxEntry } from "./InboxEntry";
import { closeInbox, popOutInbox, useInboxStore } from "./inboxStore";
import { canPopOut } from "./inboxWindow";

const ANSWER_CONTEXT = { approvalPending: true, composerEmpty: true, composerFocus: false };
/** How long "All done" stays before the panel closes by itself. */
const DONE_MS = 1_600;

const isTyping = (target: EventTarget | null) =>
  isElementOfAnyWindow(target) && target.closest("textarea") !== null;

/** The entry the keys answer, or the list itself when nothing waits. */
export const activeEntry = (list: HTMLElement | null) =>
  list?.querySelector<HTMLElement>("[data-active]") ?? list;

/** Whether the target is in the surface or merely around it, as the popup and the body are. */
const isAtSurface = (target: EventTarget | null, surface: Element) =>
  isElementOfAnyWindow(target) && (surface.contains(target) || target.contains(surface));

function isInView(entry: Element, list: Element): boolean {
  const { top, bottom } = entry.getBoundingClientRect();
  const view = list.getBoundingClientRect();
  return Math.min(bottom, view.bottom) - Math.max(top, view.top) >= (bottom - top) / 2;
}

/** Ends the list in the middle of an entry when more follow, so its edge never looks like the end. */
function cutThroughEntry(list: HTMLElement): void {
  list.style.maxHeight = "";
  if (list.scrollHeight <= list.clientHeight) return;
  const middle = Array.from(list.querySelectorAll<HTMLElement>("[data-entry]"))
    .map((entry) => entry.offsetTop - list.offsetTop + entry.offsetHeight / 2)
    .findLast((height) => height <= list.clientHeight);
  if (middle !== undefined) list.style.maxHeight = `${middle}px`;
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
  const surfaceRef = useRef<HTMLDivElement>(null);
  const answerRef = useRef<InboxAnswerHandle>(null);
  /** The pointer is in use over the list. A key takes over until it moves again. */
  const [pointerInside, setPointerInside] = useState(false);
  /** Settled before the pointer came in, so already one line high. */
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  /** Once in use, the list keeps the height it opened with. */
  const inUseRef = useRef(false);
  const done = rows.length > 0 && waiting.length === 0 && count === 0;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a settled entry gives the focus it held to the next one
  useEffect(() => {
    const list = listRef.current;
    const focused = list?.ownerDocument.activeElement ?? null;
    if (!list || !surfaceRef.current || !isAtSurface(focused, surfaceRef.current)) return;
    const target = activeKey === null ? list : activeEntry(list);
    if (target !== list && target?.contains(focused)) return;
    // Under the pointer the list stands still.
    target?.focus({ preventScroll: pointerInside });
  }, [activeKey, listRef, pointerInside]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fits the panel's height to its entries, which reach their size as their requests arrive
  useLayoutEffect(() => {
    const list = listRef.current;
    if (surface !== "panel" || list === null || rows.length === 0) return;
    cutThroughEntry(list);
    return observeResize([list, ...list.querySelectorAll("[data-entry]")], () => {
      if (!inUseRef.current) cutThroughEntry(list);
    });
  }, [listRef, rows.length, surface]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a timer closes the panel once everything is settled and nobody is in it
  useEffect(() => {
    const list = listRef.current;
    const root = surfaceRef.current;
    if (!done || surface === "window" || root === null) return;
    let timer: ReturnType<typeof setTimeout>;
    const closeSoon = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const { activeElement } = document;
        const inUse =
          (window.matchMedia("(hover: hover)").matches && root.matches(":hover")) ||
          (activeElement !== list && root.contains(activeElement));
        if (!inUse) closeInbox();
      }, DONE_MS);
    };
    closeSoon();
    root.addEventListener("pointerleave", closeSoon);
    return () => {
      clearTimeout(timer);
      root.removeEventListener("pointerleave", closeSoon);
    };
  }, [done, listRef, surface]);

  const openThread = (row: WaitingRow) => {
    if (surface === "window") window.focus();
    else closeInbox();
    openWaitingThread(router, row.item.thread);
  };

  const onKeyDown = useEffectEvent((event: KeyboardEvent, list: HTMLElement) => {
    if (event.defaultPrevented || event.isComposing) return;
    const typing = isTyping(event.target);
    const command = resolveShortcutCommand(event, keybindings, {
      matchCommand: (candidate) =>
        candidate === "approval.accept" ||
        (candidate === "approval.decline" && !typing) ||
        (candidate === "inbox.toggle" && surface === "window"),
      context: ANSWER_CONTEXT,
    });
    const plain = !(event.metaKey || event.ctrlKey || event.altKey || event.shiftKey);
    if (command === "inbox.toggle") {
      list.ownerDocument.defaultView?.close();
    } else if (command !== null) {
      const entry = list.querySelector("[data-active]");
      // The keys answer only what is on screen.
      if (entry !== null && !isInView(entry, list)) {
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
      if (!event.repeat) answerRef.current?.choose(Number(event.key) - 1);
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
    inUseRef.current = true;
    event.preventDefault();
    event.stopPropagation();
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the keys work wherever in the window the focus is, also on the body once a focused control is gone
  useEffect(() => {
    const list = listRef.current;
    const root = surfaceRef.current;
    if (!list || !root) return;
    const { ownerDocument } = root;
    const isOpenAt = (target: EventTarget | null) =>
      useInboxStore.getState().view.kind !== "closed" && isAtSurface(target, root);
    const onDocumentKeyDown = (event: KeyboardEvent) => {
      if (isOpenAt(event.target)) onKeyDown(event, list);
    };
    // A press on empty space, or a control that goes away, leaves the focus around the list.
    const onFocusOut = () =>
      requestAnimationFrame(() => {
        const { activeElement } = ownerDocument;
        if (!root.contains(activeElement) && isOpenAt(activeElement)) {
          activeEntry(list)?.focus({ preventScroll: true });
        }
      });
    ownerDocument.addEventListener("keydown", onDocumentKeyDown);
    ownerDocument.addEventListener("focusout", onFocusOut);
    return () => {
      ownerDocument.removeEventListener("keydown", onDocumentKeyDown);
      ownerDocument.removeEventListener("focusout", onFocusOut);
    };
  }, [listRef]);

  const holdPlaces = () => {
    if (pointerInside) return;
    inUseRef.current = true;
    setPointerInside(true);
    setFolded(new Set(rows.flatMap((row) => (row.outcome === null ? [] : [row.key]))));
  };

  return (
    <div
      ref={surfaceRef}
      className={cn(
        "flex min-h-0 flex-1 flex-col",
        surface !== "panel" && "@container/composer-surface",
      )}
    >
      <InboxHeader surface={surface} count={count} done={done} />
      <div
        ref={listRef}
        role="group"
        aria-label={gt`Your turn`}
        tabIndex={-1}
        className={cn(
          "flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto overscroll-contain px-2 outline-none [&>[data-entry]:has([data-unmeasured])~*]:invisible",
          surface === "sheet" ? "pb-safe" : "pb-2",
        )}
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
    </div>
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
