import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { render } from "../../test/render";
import { DraftInput, DraftTextarea } from "../components/ui/draft-input";

describe("settings draft commits", () => {
  it("preserves an external update when an untouched field loses focus", async () => {
    let saved = "~/";
    const commit = (next: string) => {
      saved = next;
    };
    await using screen = await render(<DraftInput value={saved} onCommit={commit} />);
    const input = screen.getByRole("textbox");
    await input.click();

    saved = "/projects";
    await screen.rerender(<DraftInput value={saved} onCommit={commit} />);
    await userEvent.tab();

    expect(saved).toBe("/projects");
  });

  it.each([
    ["field", DraftInput],
    ["text box", DraftTextarea],
  ])("gives the saved text of a %s back on the first Escape only", async (_kind, Field) => {
    const onCommit = vi.fn();
    const onEscape = vi.fn();
    await using screen = await render(
      <div onKeyDown={(event) => event.key === "Escape" && onEscape()}>
        <Field value="feature" onCommit={onCommit} />
      </div>,
    );
    const input = screen.getByRole("textbox");
    await input.fill("typo");
    await userEvent.keyboard("{Escape}");

    await expect.element(input).toHaveValue("feature");
    await expect.element(input).toHaveFocus();
    expect(onEscape).not.toHaveBeenCalled();

    await userEvent.keyboard("{Escape}");
    expect(onEscape).toHaveBeenCalledOnce();
    await userEvent.tab();
    expect(onCommit).not.toHaveBeenCalled();
  });
});
