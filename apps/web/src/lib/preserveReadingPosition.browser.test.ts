import { describe, expect, it, onTestFinished, vi } from "vite-plus/test";

import { fakeTimers } from "../../test/render";
import { preserveReadingPosition } from "./preserveReadingPosition";

function makeScroller(markerIndex: number) {
  const frame = document.createElement("div");
  frame.style.width = "600px";
  const scroller = document.createElement("div");
  scroller.style.cssText = "height: 300px; overflow-y: auto; font: 16px/20px serif;";
  // The marker fits one line at both widths, so whichever caret the probe picks shares its top.
  scroller.innerHTML = Array.from({ length: 30 }, (_, index) =>
    index === markerIndex
      ? "<p>Marker line.</p>"
      : `<p>${"Filler words that wrap across several lines. ".repeat(8)}</p>`,
  ).join("");
  frame.append(scroller);
  document.body.append(frame);
  onTestFinished(() => frame.remove());
  const markerText = [...scroller.querySelectorAll("p")][markerIndex]!.firstChild!;
  const markerTop = () => {
    const range = document.createRange();
    range.setStart(markerText, 0);
    range.collapse(true);
    return range.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
  };
  const narrow = (width = 300) => {
    frame.style.width = `${width}px`;
  };
  return { scroller, markerTop, narrow };
}

const scrolled = (scroller: HTMLElement) =>
  new Promise((resolve) => scroller.addEventListener("scroll", resolve, { once: true }));

/** Once `scroller` has reported its size, after the observer `preserveReadingPosition` made. */
const measured = (scroller: HTMLElement) =>
  new Promise<void>((resolve) => {
    const observer = new ResizeObserver(() => {
      observer.disconnect();
      resolve();
    });
    observer.observe(scroller);
  });

describe("preserveReadingPosition", () => {
  it("keeps the reader's line through a resize that lands before the first layout report", async () => {
    const { scroller, markerTop, narrow } = makeScroller(15);
    const stop = preserveReadingPosition(scroller);
    onTestFinished(stop);
    scroller.scrollTop += markerTop() - 24;
    scroller.dispatchEvent(new Event("scroll"));
    const before = markerTop();
    narrow();

    await vi.waitFor(() => expect(Math.abs(markerTop() - before)).toBeLessThan(2));
  });

  it("does not pull the reader back when the width changes before a scroll settles", async () => {
    using _timers = fakeTimers();
    const { scroller, markerTop, narrow } = makeScroller(20);
    onTestFinished(preserveReadingPosition(scroller));
    await measured(scroller);
    scroller.scrollTop = 200;
    await scrolled(scroller);

    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 400 }));
    scroller.scrollTop += markerTop() - 100;
    await scrolled(scroller);
    narrow();
    await measured(scroller);
    vi.advanceTimersToNextFrame();
    expect(markerTop()).toBeGreaterThan(0);
    expect(markerTop()).toBeLessThan(300);
  });

  // Keys, a dragged scrollbar and the app's own page keys send nothing but scroll events.
  it.each([
    [
      "wheel",
      (target: HTMLElement, deltaY: number) =>
        target.dispatchEvent(new WheelEvent("wheel", { deltaY })),
    ],
    ["keyboard or scrollbar", () => {}],
  ] as const)("keeps the line a %s scroll settled on", async (_input, wheel) => {
    using _timers = fakeTimers();
    const { scroller, markerTop, narrow } = makeScroller(20);
    onTestFinished(preserveReadingPosition(scroller));
    await measured(scroller);
    using caret = vi.spyOn(document, "caretPositionFromPoint");
    for (let step = 0; step < 5; step += 1) {
      wheel(scroller, 40);
      scroller.scrollTop += 40;
      await scrolled(scroller);
    }
    wheel(scroller, 400);
    scroller.scrollTop += markerTop() - 24;
    await scrolled(scroller);
    expect(caret, "looked for the line while still scrolling").not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(caret).toHaveBeenCalled();

    const before = markerTop();
    narrow();
    await measured(scroller);
    vi.advanceTimersToNextFrame();
    expect(Math.abs(markerTop() - before)).toBeLessThan(2);
  });

  it("keeps the line of a draft when the width changes right after a scroll", async () => {
    using _timers = fakeTimers();
    const { scroller, markerTop, narrow } = makeScroller(20);
    scroller.contentEditable = "true";
    onTestFinished(preserveReadingPosition(scroller));
    await measured(scroller);
    scroller.scrollTop += markerTop() - 24;
    await scrolled(scroller);
    const before = markerTop();
    narrow();
    await measured(scroller);
    vi.advanceTimersToNextFrame();
    expect(Math.abs(markerTop() - before)).toBeLessThan(2);
  });

  it("keeps the line through a width that changes frame by frame", async () => {
    using _timers = fakeTimers();
    const { scroller, markerTop, narrow } = makeScroller(20);
    onTestFinished(preserveReadingPosition(scroller));
    await measured(scroller);
    scroller.scrollTop += markerTop() - 24;
    await scrolled(scroller);
    vi.runAllTimers();
    const before = markerTop();
    for (const width of [540, 480, 420, 360, 300]) {
      narrow(width);
      await measured(scroller);
      vi.advanceTimersToNextFrame();
      // The scroll events of the correction come with the next real frame.
      await measured(scroller);
    }
    expect(Math.abs(markerTop() - before)).toBeLessThan(2);
  });
});
