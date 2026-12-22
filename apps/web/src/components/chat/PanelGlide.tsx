import { Component, type RefObject } from "react";

import { GLIDE_EASING, glideFrom, glideProgress, stopGlide } from "../../lib/glide";
import { useSidebarVisibility } from "../ui/sidebar";

interface PanelLayout {
  readonly threadKey: string | null;
  readonly sidebarOpen: boolean;
  readonly rightPanelOpen: boolean;
  readonly terminalOpen: boolean;
  readonly startScreen: boolean;
  /** Names what stands above the conversation or the composer now, such as a request. */
  readonly notices: string;
}

/** Popups take as long to leave. */
const REQUEST_FADE_MS = 100;

const PANELS = ["startScreen", "terminalOpen", "rightPanelOpen", "sidebarOpen", "notices"] as const;

interface PanelGlideMotionProps extends PanelLayout {
  readonly columnRef: RefObject<HTMLElement | null>;
  /** Zero moves everything at once. */
  readonly durationMs: number;
}

/** A copy of something about to leave the page, and where it stood. */
interface Leaving {
  readonly element: HTMLElement;
  readonly rect: DOMRect;
}

interface Before {
  readonly leftStartScreen: boolean;
  readonly composer: DOMRect | null;
  readonly title: DOMRect | null;
  readonly row: { readonly element: HTMLElement; readonly top: number } | null;
  readonly headline: Leaving | null;
  /** The card of the request that waited, and itself, to tell whether it has left. */
  readonly request: (Leaving & { readonly live: HTMLElement }) | null;
  /** How far the motion this one turns back had come. */
  readonly progress: number;
}

const find = (column: HTMLElement, selector: string) => column.querySelector<HTMLElement>(selector);
const composerCard = (column: HTMLElement) => find(column, "[data-chat-composer-stack]");
const composerDock = (column: HTMLElement) => find(column, "[data-chat-composer-overlay]");
const titleOf = (column: HTMLElement) => find(column, "[data-chat-title]");
const conversationOf = (column: HTMLElement) =>
  find(column, '[data-workspace-area="conversation"]');
/** The rows without the header and footer, which keep the scroll range as it is. */
const rowsOf = (column: HTMLElement) =>
  find(column, ".messages-timeline-row-frame")?.parentElement?.parentElement;

function lastRow(column: HTMLElement): Before["row"] {
  const rows = column.querySelectorAll<HTMLElement>("[data-timeline-row-id]");
  const element = rows.item(rows.length - 1);
  return element ? { element, top: element.getBoundingClientRect().top } : null;
}

const leaving = (element: HTMLElement): Leaving => ({
  element: element.cloneNode(true) as HTMLElement,
  rect: element.getBoundingClientRect(),
});

/** What left the page in this commit fades as a copy where it stood. */
function fadeOut(place: HTMLElement | null, left: Leaving | null, duration: number) {
  if (!left || !place) return;
  const origin = place.getBoundingClientRect();
  const { element, rect } = left;
  Object.assign(element.style, {
    position: "absolute",
    left: `${rect.left - origin.left}px`,
    top: `${rect.top - origin.top}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    margin: "0",
    pointerEvents: "none",
  });
  element.inert = true;
  element.setAttribute("aria-hidden", "true");
  place.append(element);
  const animation = element.animate([{ opacity: 1 }, { opacity: 0 }], {
    duration,
    easing: GLIDE_EASING,
    fill: "forwards",
  });
  void animation.finished.catch(() => undefined).then(() => element.remove());
}

/**
 * The page takes its new size in one commit when a panel opens or closes, so text wraps once and
 * the frames after it cost nothing. This moves what the panel pushed from where it was to where it
 * now is. A class, because only `getSnapshotBeforeUpdate` can read the positions, including those of
 * a motion still under way, before the commit changes them.
 */
class PanelGlideMotion extends Component<PanelGlideMotionProps> {
  private toggled: keyof PanelLayout | undefined;

  override getSnapshotBeforeUpdate(previous: PanelGlideMotionProps): Before | null {
    const { props } = this;
    const column = props.columnRef.current;
    if (!column || props.durationMs === 0 || previous.threadKey !== props.threadKey) return null;
    const toggled = PANELS.find((panel) => previous[panel] !== props[panel]);
    if (toggled === undefined) return null;
    const glided = [composerDock(column), composerCard(column)].filter(
      (element) => element !== null,
    );
    const turnedBack = toggled === this.toggled;
    this.toggled = toggled;
    // The composer stays where it is when a notice comes; only the rows make room.
    const movesPage = toggled !== "notices";
    const leftStartScreen = previous.startScreen && !props.startScreen;
    const headline = leftStartScreen ? find(column, "[data-draft-headline]") : null;
    const request = toggled === "notices" ? find(column, "[data-your-turn-card]") : null;
    return {
      leftStartScreen,
      composer: (movesPage && composerCard(column)?.getBoundingClientRect()) || null,
      title: (movesPage && titleOf(column)?.getBoundingClientRect()) || null,
      row: toggled === "terminalOpen" || toggled === "notices" ? lastRow(column) : null,
      headline: headline && leaving(headline),
      request: request && { ...leaving(request), live: request },
      progress: turnedBack ? Math.min(...glided.map((element) => glideProgress(element))) : 1,
    };
  }

  override componentDidUpdate(
    _previous: PanelGlideMotionProps,
    _state: unknown,
    before: Before | null,
  ) {
    const column = this.props.columnRef.current;
    if (!before || !column) return;
    if (before.request && !before.request.live.isConnected) {
      // Nothing may take the copy for a request that still waits.
      delete before.request.element.dataset.yourTurnCard;
      // In the composer, whose width decides how the card is laid out.
      fadeOut(find(column, '[data-slot="composer-shell"]'), before.request, REQUEST_FADE_MS);
    }
    // The composer's place on the start screen follows from this commit alone. Started here, the
    // browser sees it stay where it was; the observer below corrects it for the details card.
    if (before.leftStartScreen) this.moveComposer(column, before);
    // Observers report in the order they were made, so this one follows the layout and everything
    // the canvas and the list do in response to it, still before the paint.
    // oxlint-disable-next-line t3code/no-raw-resize-observer -- sets no state, and the shared observer reports before the list has scrolled
    const observer = new ResizeObserver(() => {
      observer.disconnect();
      this.move(column, before);
    });
    observer.observe(column);
  }

  /** Returns how far sideways the conversation has moved. */
  private moveComposer(column: HTMLElement, before: Before): number {
    const dock = composerDock(column);
    const card = composerCard(column);
    if (!dock || !card || !before.composer) return 0;
    stopGlide(dock);
    stopGlide(card);
    const composer = card.getBoundingClientRect();
    const x = before.composer.left - composer.left;
    // The dock spans the page, so sideways only the card in it has moved.
    glideFrom(dock, { x: 0, y: before.composer.top - composer.top }, this.duration(before));
    glideFrom(card, { x, y: 0 }, this.duration(before));
    return x;
  }

  /** Reversing takes as long as the way back. */
  private duration(before: Before) {
    return Math.max(1, this.props.durationMs * before.progress);
  }

  private move(column: HTMLElement, before: Before) {
    const title = titleOf(column);
    const conversation = conversationOf(column);
    const rows = rowsOf(column);
    for (const element of [title, conversation, rows]) {
      if (element) stopGlide(element);
    }
    const duration = this.duration(before);
    const x = this.moveComposer(column, before);
    if (conversation) {
      // The first message appears in its place while the composer makes room.
      glideFrom(
        conversation,
        { x: before.leftStartScreen ? 0 : x, y: 0 },
        duration,
        before.leftStartScreen,
      );
    }
    if (title && before.title) {
      const now = title.getBoundingClientRect().left;
      const edge = column.getBoundingClientRect().left - now;
      const from = before.title.left - now;
      // The page clips what reaches under the sidebar, so a title from there starts at the edge.
      glideFrom(title, { x: Math.max(from, edge), y: 0 }, duration, from < edge);
    }
    if (rows && before.row?.element.isConnected) {
      const y = before.row.top - before.row.element.getBoundingClientRect().top;
      glideFrom(rows, { x: 0, y }, duration);
    }
    fadeOut(find(column, "[data-chat-canvas]"), before.headline, duration / 2);
  }

  override render() {
    return null;
  }
}

/** Reads the sidebar here, so opening it does not re-render the chat. */
export function PanelGlide(props: Omit<PanelGlideMotionProps, "sidebarOpen">) {
  return <PanelGlideMotion {...props} sidebarOpen={useSidebarVisibility()} />;
}
