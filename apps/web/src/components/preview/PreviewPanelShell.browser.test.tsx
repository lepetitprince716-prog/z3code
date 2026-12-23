import type { CSSProperties, ReactNode } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import stylesheet from "~/index.css?inline";
import { act, render, type Screen, stubGlobal } from "../../../test/render";
import { PreviewPanelShell } from "./PreviewPanelShell";

function Workspace(props: { open: boolean; present?: boolean; children?: ReactNode }) {
  return (
    <div>
      <div data-workspace-area="composer">
        <input aria-label="Message New thread" />
      </div>
      <button type="button" aria-label="Toggle right panel" data-right-panel-toggle />
      {(props.present ?? true) ? (
        <PreviewPanelShell mode="inline" open={props.open}>
          {props.children ?? <div role="region" aria-label="Open a panel" tabIndex={-1} />}
        </PreviewPanelShell>
      ) : null}
    </div>
  );
}

// Mirrors rightPanel.toggle from the composer: the panel opens and the shortcut focuses its content.
async function openPanelFromComposer(screen: Screen) {
  await userEvent.click(screen.getByRole("textbox", { name: "Message New thread" }));
  await screen.rerender(<Workspace open />);
  await act(() => screen.getByRole("region", { name: "Open a panel" }).element().focus());
}

describe("PreviewPanelShell focus", () => {
  it("returns focus to the composer when a panel opened from it collapses", async () => {
    await using screen = await render(<Workspace open={false} />);
    await openPanelFromComposer(screen);

    await screen.rerender(<Workspace open={false} />);

    await expect.element(screen.getByRole("textbox", { name: "Message New thread" })).toHaveFocus();
  });

  it("returns focus to the composer when a panel opened from it unmounts", async () => {
    await using screen = await render(<Workspace open={false} />);
    await openPanelFromComposer(screen);

    await screen.rerender(<Workspace open={false} present={false} />);

    await expect.element(screen.getByRole("textbox", { name: "Message New thread" })).toHaveFocus();
  });
});

describe("PreviewPanelShell resize", () => {
  it("gives the conversation its whole width in the commit that closes the panel", async () => {
    const styles = document.createElement("style");
    styles.textContent = stylesheet;
    document.head.append(styles);
    const row = (open: boolean) => (
      <div
        data-panel-animations="true"
        style={
          { display: "flex", width: 1000, "--panel-animation-duration": "400ms" } as CSSProperties
        }
      >
        <div role="region" aria-label="Conversation" style={{ flex: 1, minWidth: 0 }} />
        <PreviewPanelShell mode="inline" open={open}>
          <div role="region" aria-label="Panel content" />
        </PreviewPanelShell>
      </div>
    );
    try {
      await using screen = await render(row(false));
      const width = () =>
        screen.getByRole("region", { name: "Conversation" }).element().getBoundingClientRect()
          .width;
      expect(width()).toBe(1000);
      await screen.rerender(row(true));
      const beside = width();
      expect(beside).toBeLessThan(1000);
      await screen.rerender(row(false));
      expect(width()).toBe(1000);
      await screen.rerender(row(true));
      expect(width()).toBe(beside);
    } finally {
      styles.remove();
    }
  });

  it("resizes the clipped content without changing the width property on its descendants", async () => {
    const storageKey = "test:preview-panel-live-width";
    const styles = document.createElement("style");
    styles.textContent = stylesheet;
    document.head.append(styles);
    const panel = (open: boolean) => (
      <div style={{ width: 1000 }}>
        <PreviewPanelShell mode="inline" widthStorageKey={storageKey} open={open}>
          <div role="region" aria-label="Panel content" />
        </PreviewPanelShell>
      </div>
    );
    try {
      using _width = stubGlobal("innerWidth", 1000);
      localStorage.setItem(storageKey, "400");
      await using screen = await render(panel(true));
      const handle = screen.getByRole("separator").element();
      const host = handle.parentElement!;
      const content = screen.getByRole("region", { name: "Panel content" }).element();
      const inheritedWidth = () => getComputedStyle(content).getPropertyValue("--resizable-width");
      const before = inheritedWidth();
      const pointer = { bubbles: true, pointerId: 1, button: 0 };
      // Synthetic events have no active browser pointer to capture.
      using _capture = vi.spyOn(handle, "setPointerCapture").mockImplementation(() => {});
      await act(() => {
        handle.dispatchEvent(new PointerEvent("pointerdown", { ...pointer, clientX: 500 }));
        handle.dispatchEvent(new PointerEvent("pointermove", { ...pointer, clientX: 460 }));
      });

      await vi.waitFor(() => {
        expect(host.getBoundingClientRect().width).toBe(440);
        expect(content.getBoundingClientRect().width).toBe(439);
      });
      expect(inheritedWidth()).toBe(before);

      await act(() => {
        handle.dispatchEvent(new PointerEvent("pointerup", { ...pointer, clientX: 460 }));
      });
      await screen.rerender(panel(false));
      expect(content.getBoundingClientRect().width).toBe(439);
    } finally {
      styles.remove();
      localStorage.removeItem(storageKey);
    }
  });
});

describe("PreviewPanelShell width", () => {
  it("follows the arrow keys and stops at its limits", async () => {
    using _width = stubGlobal("innerWidth", 1400);
    localStorage.removeItem("t3code:preview-panel-width");
    await using screen = await render(
      <div style={{ display: "flex", width: 1000 }}>
        <PreviewPanelShell mode="inline">content</PreviewPanelShell>
      </div>,
    );
    const edge = screen.getByRole("separator", { name: "Panel width" });
    const panel = screen.container.querySelector<HTMLElement>("[data-preview-panel-mode]")!;
    const width = () => Number(edge.element().getAttribute("aria-valuenow"));
    const start = width();
    await act(() => edge.element().focus());

    await userEvent.keyboard("{ArrowLeft}");
    expect(width()).toBe(start + 16);
    expect(panel.offsetWidth).toBe(start + 16);
    await userEvent.keyboard("{ArrowRight}{ArrowRight}");
    expect(width()).toBe(start - 16);

    await userEvent.keyboard("{Home}");
    expect(edge.element()).toHaveAttribute("aria-valuenow", edge.element().ariaValueMin!);
    await userEvent.keyboard("{ArrowRight}");
    expect(edge.element()).toHaveAttribute("aria-valuenow", edge.element().ariaValueMin!);
    await userEvent.keyboard("{End}");
    expect(edge.element()).toHaveAttribute("aria-valuenow", edge.element().ariaValueMax!);
    localStorage.removeItem("t3code:preview-panel-width");
  });
});
