import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { render } from "../../../test/render";
import { SidebarContent } from "../ui/sidebar";
import { type SidebarRouteReveal, useActiveRowReveal } from "./routeReveal";
import { sidebarRowSurfaceClassName } from "./SidebarRowParts";

const ROW_HEIGHT_PX = 24;

function RevealList(props: {
  readonly reveal: SidebarRouteReveal;
  readonly rowKeys: ReadonlyArray<string>;
  readonly activeKey: string | null;
}) {
  const revealActiveRow = useActiveRowReveal(props.reveal, props.activeKey);
  return (
    <ul aria-label="Threads" style={{ height: ROW_HEIGHT_PX * 4, overflowY: "auto", margin: 0 }}>
      {props.rowKeys.map((key) => (
        <li
          key={key}
          ref={key === props.activeKey ? (row) => revealActiveRow(row, key) : undefined}
          tabIndex={-1}
          style={{ height: ROW_HEIGHT_PX }}
        >
          {key}
        </li>
      ))}
    </ul>
  );
}

function FadingRows(props: {
  readonly reveal: SidebarRouteReveal;
  readonly rowKeys: ReadonlyArray<string>;
  readonly activeKey: string;
}) {
  const revealActiveRow = useActiveRowReveal(props.reveal, props.activeKey);
  return props.rowKeys.map((key) => (
    <button
      key={key}
      type="button"
      ref={key === props.activeKey ? (row) => revealActiveRow(row, key) : undefined}
      className={sidebarRowSurfaceClassName({ filled: key === props.activeKey })}
    >
      <span className="block h-13">{key}</span>
    </button>
  ));
}

const rowKeys = (count: number) => Array.from({ length: count }, (_, index) => `thread-${index}`);
const newReveal = (): SidebarRouteReveal => ({ observedKey: null, pendingKey: null });

describe("useActiveRowReveal", () => {
  it("scrolls an off-screen row into view when the route opens its thread", async () => {
    const reveal = newReveal();
    const keys = rowKeys(50);
    await using screen = await render(
      <RevealList reveal={reveal} rowKeys={keys} activeKey="thread-0" />,
      // No router: the route arrives as the activeKey prop.
      { router: false },
    );
    const target = screen.getByText("thread-40", { exact: true });
    await expect.element(target).not.toBeInViewport();

    await screen.rerender(<RevealList reveal={reveal} rowKeys={keys} activeKey="thread-40" />);

    await expect.element(target).toBeInViewport();
  });

  it("moves a clicked row out of the list's fading edge, and no other", async () => {
    const keys = rowKeys(50);
    const reveal = newReveal();
    const list = (activeKey: string) => (
      <div className="flex h-80 w-64 flex-col">
        <SidebarContent>
          <FadingRows reveal={reveal} rowKeys={keys} activeKey={activeKey} />
        </SidebarContent>
      </div>
    );
    await using screen = await render(list("thread-0"), { router: false });
    const viewport = screen.container.querySelector<HTMLElement>(
      "[data-slot=scroll-area-viewport]",
    )!;
    const fade = Number.parseFloat(getComputedStyle(viewport).getPropertyValue("--fade-size")) * 16;
    expect(fade).toBe(12);
    const clearance = (row: Element) => {
      const edge = viewport.getBoundingClientRect();
      const { top, bottom } = row.getBoundingClientRect();
      return Math.min(top - edge.top, edge.bottom - bottom);
    };

    // A row that reaches into the fade at the lower edge, and then one at the upper edge.
    for (const [key, edge] of [
      ["thread-9", "bottom"],
      ["thread-8", "top"],
    ] as const) {
      const row = screen.getByText(key, { exact: true }).element().closest("button")!;
      const { [edge]: at } = row.getBoundingClientRect();
      viewport.scrollTop +=
        at - viewport.getBoundingClientRect()[edge] - 5 * (edge === "top" ? -1 : 1);
      expect(clearance(row)).toBeLessThan(fade);
      await userEvent.hover(row);
      await screen.rerender(list(key));
      await vi.waitFor(() => expect(clearance(row)).toBeGreaterThanOrEqual(fade));
    }

    const { scrollTop } = viewport;
    await screen.rerender(list("thread-10"));
    await vi.waitFor(() => expect(reveal.pendingKey).toBeNull());
    expect(viewport.scrollTop).toBe(scrollTop);
  });

  it("reveals the active row when it mounts after the shells arrive", async () => {
    const reveal = newReveal();
    // The route already names the thread, but its environment's shells have not
    // listed it yet.
    await using screen = await render(
      <RevealList reveal={reveal} rowKeys={rowKeys(5)} activeKey="thread-40" />,
      // No router: the route arrives as the activeKey prop.
      { router: false },
    );
    await expect.element(screen.getByText("thread-4", { exact: true })).toBeInTheDocument();

    await screen.rerender(
      <RevealList reveal={reveal} rowKeys={rowKeys(50)} activeKey="thread-40" />,
    );

    await expect.element(screen.getByText("thread-40", { exact: true })).toBeInViewport();
  });

  it("reveals a distant row nested inside a content-visibility:auto item, including after a hidden sheet opens", async () => {
    function SkippedContentList(props: {
      readonly reveal: SidebarRouteReveal;
      readonly rowKeys: ReadonlyArray<string>;
      readonly activeKey: string | null;
      readonly initiallyHidden?: boolean;
    }) {
      const revealActiveRow = useActiveRowReveal(props.reveal, props.activeKey);
      return (
        <div
          data-testid="sheet-wrapper"
          style={props.initiallyHidden ? { display: "none" } : undefined}
        >
          <ul
            aria-label="Threads"
            style={{ height: ROW_HEIGHT_PX * 4, overflowY: "auto", margin: 0, padding: 0 }}
          >
            {props.rowKeys.map((key) => (
              <li
                key={key}
                data-thread-item={key}
                style={{
                  listStyle: "none",
                  contentVisibility: "auto",
                  containIntrinsicSize: `auto ${ROW_HEIGHT_PX}px`,
                }}
              >
                <div
                  ref={key === props.activeKey ? (row) => revealActiveRow(row, key) : undefined}
                  style={{ height: ROW_HEIGHT_PX }}
                >
                  {key}
                </div>
              </li>
            ))}
          </ul>
        </div>
      );
    }

    const errors: string[] = [];
    const onError = (event: ErrorEvent) => errors.push(event.message);
    window.addEventListener("error", onError);
    try {
      const keys = rowKeys(200);
      const reveal = newReveal();
      {
        await using screen = await render(
          <SkippedContentList reveal={reveal} rowKeys={keys} activeKey="thread-0" />,
          { router: false },
        );

        await screen.rerender(
          <SkippedContentList reveal={reveal} rowKeys={keys} activeKey="thread-180" />,
        );
        await expect.element(screen.getByText("thread-180", { exact: true })).toBeInViewport();
        expect(reveal.pendingKey).toBeNull();
      }

      // Mount a fresh list at scrollTop=0 so the distant row stays skipped by content-visibility:auto
      // when the kept-mounted narrow sheet opens without re-rendering rows.
      const sheetReveal = newReveal();
      using getClientRects = vi.spyOn(Element.prototype, "getClientRects");
      await using sheetScreen = await render(
        <SkippedContentList
          reveal={sheetReveal}
          rowKeys={keys}
          activeKey="thread-190"
          initiallyHidden
        />,
        { router: false },
      );
      await vi.waitFor(() => expect(getClientRects).toHaveBeenCalled());
      expect(sheetReveal.pendingKey).toBe("thread-190");

      const wrapper = sheetScreen.getByTestId("sheet-wrapper").element() as HTMLElement;
      wrapper.style.display = "";
      await expect.element(sheetScreen.getByText("thread-190", { exact: true })).toBeInViewport();
      expect(sheetReveal.pendingKey).toBeNull();
      expect(errors).toEqual([]);
    } finally {
      window.removeEventListener("error", onError);
    }
  });
});
