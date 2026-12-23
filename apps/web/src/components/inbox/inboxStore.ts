import { create } from "zustand";

import { openInboxWindow } from "./inboxWindow";

export type InboxView =
  | { readonly kind: "closed" }
  | { readonly kind: "panel" }
  | { readonly kind: "window"; readonly target: Window };

const CLOSED: InboxView = { kind: "closed" };

interface InboxState {
  readonly view: InboxView;
  /** Where the panel hangs: the count as it stood when it opened, because a count of 0 goes. */
  readonly anchor: DOMRect;
  /** Loaded with the first thread that waits, so opening it takes one frame. */
  readonly loaded: boolean;
}

export const useInboxStore = create<InboxState>(() => ({
  view: CLOSED,
  anchor: new DOMRect(),
  loaded: false,
}));

/** The list lies over the page, so the thread behind it takes no keys. */
export const isInboxPanelOpen = () => useInboxStore.getState().view.kind === "panel";

export const importInbox = () => import("./Inbox");

let loading: Promise<void> | null = null;

export function loadInbox(): Promise<void> {
  loading ??= importInbox().then(
    () => useInboxStore.setState({ loaded: true }),
    (error: unknown) => {
      loading = null;
      throw error;
    },
  );
  return loading;
}

const COUNT_SELECTOR = '[data-testid="waiting-count"]';

export const isWaitingCount = (target: EventTarget | null) =>
  target instanceof Element && target.closest(COUNT_SELECTOR) !== null;

/** The count on screen, or the corner it stands in while nothing waits. */
function readAnchor(): DOMRect {
  for (const count of document.querySelectorAll(COUNT_SELECTOR)) {
    const rect = count.getBoundingClientRect();
    if (rect.width > 0 && rect.right > 0) return rect;
  }
  return document.querySelector("[data-sidebar-control]")?.getBoundingClientRect() ?? new DOMRect();
}

export function toggleInbox(): void {
  const { view } = useInboxStore.getState();
  if (view.kind === "window") {
    view.target.focus();
    return;
  }
  if (view.kind === "panel") {
    closeInbox();
    return;
  }
  void loadInbox().then(() =>
    useInboxStore.setState({ view: { kind: "panel" }, anchor: readAnchor() }),
  );
}

export function closeInbox(): void {
  useInboxStore.setState({ view: CLOSED });
}

/** Moves the list into a small window that stays above other apps. */
export async function popOutInbox(title: string): Promise<void> {
  const target = await openInboxWindow(title, () => useInboxStore.setState({ view: CLOSED }));
  useInboxStore.setState({ view: { kind: "window", target } });
}
