import { useGT } from "gt-react";
import { ChevronLeft, ChevronRight, type LucideIcon } from "lucide-react";
import {
  type ComponentProps,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react";

import { observeResize } from "~/lib/observeResize";
import { Button } from "./ui/button";
import { ScrollArea } from "./ui/scroll-area";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";

const SCROLL_EDGE_TOLERANCE = 1;
const NO_OVERFLOW = { hasOverflow: false, canScrollLeft: false, canScrollRight: false };

function scrollViewport(strip: HTMLElement | null): HTMLDivElement | null {
  return strip?.querySelector<HTMLDivElement>('[data-slot="scroll-area-viewport"]') ?? null;
}

/**
 * One row of tabs with its actions after them. When the tabs outgrow it, they fade at their ends,
 * scroll with the wheel and by two arrows, and the tab marked `data-active-tab="true"` stays in
 * view. The actions never scroll.
 */
export function TabStrip({
  activeTabId,
  scrollLabel,
  listRef,
  actions,
  children,
  ...listProps
}: {
  readonly activeTabId: string | null;
  /** Names the pair of arrows. */
  readonly scrollLabel: string;
  readonly listRef?: RefObject<HTMLDivElement | null>;
  readonly actions: ReactNode;
  readonly children: ReactNode;
} & Pick<ComponentProps<typeof ScrollArea>, "onKeyDown">) {
  const gt = useGT();
  const stripRef = useRef<HTMLDivElement>(null);
  const [scrollState, setScrollState] = useState(NO_OVERFLOW);
  const { hasOverflow } = scrollState;

  const attach = (strip: HTMLDivElement | null) => {
    const viewport = scrollViewport(strip);
    if (!strip || !viewport) return;
    stripRef.current = strip;
    const update = () => {
      // The arrows take up space in the strip only while the tabs overflow.
      const hasOverflow = viewport.scrollWidth - strip.clientWidth > SCROLL_EDGE_TOLERANCE;
      const canScrollLeft = hasOverflow && viewport.scrollLeft > SCROLL_EDGE_TOLERANCE;
      const canScrollRight =
        hasOverflow &&
        viewport.scrollLeft + viewport.clientWidth < viewport.scrollWidth - SCROLL_EDGE_TOLERANCE;
      setScrollState((current) =>
        current.hasOverflow === hasOverflow &&
        current.canScrollLeft === canScrollLeft &&
        current.canScrollRight === canScrollRight
          ? current
          : { hasOverflow, canScrollLeft, canScrollRight },
      );
    };
    // Only a vertical mouse wheel is translated. Horizontal input scrolls natively, since
    // consuming it keeps Chromium from starting the gesture scroll that swipe navigation tracks.
    const handleWheel = (event: WheelEvent) => {
      if (event.ctrlKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
      let delta = event.deltaY;
      if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) delta *= 16;
      if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE) delta *= viewport.clientWidth;

      const previousScrollLeft = viewport.scrollLeft;
      viewport.scrollLeft += delta;
      if (viewport.scrollLeft === previousScrollLeft) return;
      event.preventDefault();
      update();
    };

    const content = viewport.firstElementChild;
    const stopObserving = observeResize(
      content ? [strip, viewport, content] : [strip, viewport],
      update,
    );
    viewport.addEventListener("scroll", update, { passive: true });
    viewport.addEventListener("wheel", handleWheel, { passive: false });
    update();
    return () => {
      stripRef.current = null;
      stopObserving();
      viewport.removeEventListener("scroll", update);
      viewport.removeEventListener("wheel", handleWheel);
    };
  };

  // A newly active tab, or tabs that start overflowing, can sit outside the scrolled strip.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- scrolls the active tab DOM node into view after it changes or the tab strip starts overflowing
  useEffect(() => {
    if (activeTabId === null || !hasOverflow) return;
    stripRef.current
      ?.querySelector("[data-active-tab='true']")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activeTabId, hasOverflow]);

  const scroll = (direction: -1 | 1) => {
    const viewport = scrollViewport(stripRef.current);
    if (!viewport) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    viewport.scrollBy({
      left: direction * Math.max(120, viewport.clientWidth * 0.75),
      behavior: reduceMotion ? "auto" : "smooth",
    });
  };

  return (
    <div className="flex h-full min-w-0 flex-1 items-center gap-1">
      <div ref={attach} className="flex h-full min-w-0 items-center gap-1">
        <ScrollArea
          ref={listRef}
          radius="none"
          hideScrollbars
          scrollFade
          className="min-w-0 flex-1"
          {...listProps}
        >
          <div className="flex h-full w-max min-w-full items-center gap-1 in-data-dragging-selection:overflow-x-clip">
            {children}
          </div>
        </ScrollArea>
        {hasOverflow ? (
          <div
            className="flex shrink-0 items-center gap-0.5 [-webkit-app-region:no-drag]"
            role="group"
            aria-label={scrollLabel}
          >
            <ScrollButton
              icon={ChevronLeft}
              label={gt`Scroll tabs left`}
              disabled={!scrollState.canScrollLeft}
              onClick={() => scroll(-1)}
            />
            <ScrollButton
              icon={ChevronRight}
              label={gt`Scroll tabs right`}
              disabled={!scrollState.canScrollRight}
              onClick={() => scroll(1)}
            />
          </div>
        ) : null}
      </div>
      {actions}
    </div>
  );
}

function ScrollButton({
  icon: Icon,
  label,
  disabled,
  onClick,
}: {
  readonly icon: LucideIcon;
  readonly label: string;
  readonly disabled: boolean;
  readonly onClick: () => void;
}) {
  return (
    <SharedTooltipTrigger
      render={
        <span className="inline-flex">
          <Button
            aria-label={label}
            disabled={disabled}
            onClick={onClick}
            size="icon-xs"
            variant="ghost"
          >
            <Icon />
          </Button>
        </span>
      }
      label={label}
    />
  );
}
