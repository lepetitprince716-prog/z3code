import "~/index.css";

import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../test/render";
import { TabStrip } from "./TabStrip";

function Terminals({ count, active = count }: { count: number; active?: number }) {
  return (
    <div className="flex h-10 w-80">
      <TabStrip
        activeTabId={String(active)}
        scrollLabel="Scroll terminal tabs"
        actions={
          <button type="button" className="shrink-0">
            New terminal
          </button>
        }
      >
        {Array.from({ length: count }, (_, index) => (
          <button
            key={index}
            type="button"
            className="w-24 shrink-0"
            data-active-tab={index + 1 === active}
          >
            Terminal {index + 1}
          </button>
        ))}
      </TabStrip>
    </div>
  );
}

const tab = (index: number) => page.getByRole("button", { name: `Terminal ${index}`, exact: true });

it("brings a tab that opens past the end of the strip into view", async () => {
  await using screen = await render(<Terminals count={2} />);
  await expect
    .element(page.getByRole("button", { name: "Scroll tabs left" }))
    .not.toBeInTheDocument();

  await screen.rerender(<Terminals count={6} />);
  await expect.element(tab(6)).toBeInViewport({ ratio: 0.99 });
  await expect.element(tab(1)).not.toBeInViewport();
  // The actions stay beside the tabs and take no part in their scrolling.
  const add = page.getByRole("button", { name: "New terminal" });
  await expect.element(add).toBeInViewport({ ratio: 0.99 });

  await screen.rerender(<Terminals count={6} active={1} />);
  await expect.element(tab(1)).toBeInViewport({ ratio: 0.99 });
  await expect.element(add).toBeInViewport({ ratio: 0.99 });
});

it("reaches tabs out of sight with its arrows", async () => {
  await using _screen = await render(<Terminals count={6} />);
  await expect.element(page.getByRole("button", { name: "Scroll tabs right" })).toBeDisabled();
  const left = page.getByRole("button", { name: "Scroll tabs left" });
  await userEvent.click(left);
  await expect.element(tab(6)).not.toBeInViewport();
  await expect.element(page.getByRole("button", { name: "Scroll tabs right" })).toBeEnabled();
});
