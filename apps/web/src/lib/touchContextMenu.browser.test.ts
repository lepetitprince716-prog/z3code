import { describe, expect, it, vi } from "vite-plus/test";

import { fakeTimers } from "../../test/render";
import { attachTouchContextMenu } from "./touchContextMenu";

function pressableRow() {
  const timers = fakeTimers();
  const list = document.createElement("div");
  const row = document.createElement("button");
  list.append(row);
  document.body.append(list);
  const detach = attachTouchContextMenu(list);
  const opened = vi.fn();
  const clicked = vi.fn();
  row.addEventListener("click", clicked);
  row.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    opened(event.clientX, event.clientY);
  });
  const touch = (type: string, x = 20, y = 20) =>
    row.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerType: "touch",
        isPrimary: true,
        clientX: x,
        clientY: y,
      }),
    );
  return {
    row,
    opened,
    clicked,
    touch,
    // As browsers do: the click follows unless the page cancels the lift.
    lift: () => {
      touch("pointerup");
      if (row.dispatchEvent(new TouchEvent("touchend", { bubbles: true, cancelable: true }))) {
        row.click();
      }
    },
    [Symbol.dispose]: () => {
      detach?.();
      list.remove();
      timers[Symbol.dispose]();
    },
  };
}

describe("long press", () => {
  it("opens the row's menu where the finger rests and swallows the click that follows", () => {
    using press = pressableRow();
    press.touch("pointerdown", 30, 40);
    vi.advanceTimersByTime(600);
    expect(press.opened).toHaveBeenCalledExactlyOnceWith(30, 40);
    press.lift();
    expect(press.clicked).not.toHaveBeenCalled();
    press.touch("pointerdown");
    press.lift();
    expect(press.clicked).toHaveBeenCalledOnce();
  });

  it("leaves taps and scrolls alone", () => {
    using press = pressableRow();
    press.touch("pointerdown");
    vi.advanceTimersByTime(200);
    press.lift();
    vi.advanceTimersByTime(600);
    press.touch("pointerdown");
    press.touch("pointermove", 20, 60);
    vi.advanceTimersByTime(600);
    expect(press.opened).not.toHaveBeenCalled();
    expect(press.clicked).toHaveBeenCalledOnce();
  });

  it("does not open a second menu where the browser opened one", () => {
    using press = pressableRow();
    press.touch("pointerdown");
    vi.advanceTimersByTime(400);
    press.row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    vi.advanceTimersByTime(600);
    expect(press.opened).toHaveBeenCalledOnce();
  });
});
