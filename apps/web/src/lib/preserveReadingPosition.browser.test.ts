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
  const narrow = () => {
    frame.style.width = "300px";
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

  it("keeps the line a wheel scroll settled on", async () => {
    using _timers = fakeTimers();
    const { scroller, markerTop, narrow } = makeScroller(20);
    onTestFinished(preserveReadingPosition(scroller));
    await measured(scroller);
    using caret = vi.spyOn(document, "caretPositionFromPoint");
    for (let step = 0; step < 5; step += 1) {
      scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 40 }));
      scroller.scrollTop += 40;
      await scrolled(scroller);
    }
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 400 }));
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
});
