import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { SettingsNumberField } from "./SettingsNumberField";

const field = (onCommit: (value: number) => void, onEscape = () => {}) => (
  <div onKeyDown={(event) => event.key === "Escape" && onEscape()}>
    <SettingsNumberField label="Days" value={14} min={1} max={90} onCommit={onCommit} />
  </div>
);

it.each([
  ["30", 30],
  ["91", 90],
  ["0", 1],
])("saves %s once typing is finished, held to its limits", async (typed, saved) => {
  const onCommit = vi.fn();
  await using screen = await render(field(onCommit));
  await userEvent.fill(screen.getByLabelText("Days", { exact: true }), typed);
  expect(onCommit).not.toHaveBeenCalled();
  await userEvent.keyboard("{Enter}");
  expect(onCommit.mock.calls).toEqual([[saved]]);
});

it("gives the saved number back on the first Escape only", async () => {
  const onCommit = vi.fn();
  const onEscape = vi.fn();
  await using screen = await render(field(onCommit, onEscape));
  const input = screen.getByLabelText("Days", { exact: true });
  for (const typed of ["3", "", "+"]) {
    await userEvent.fill(input, typed);
    await userEvent.keyboard("{Escape}");
    await expect.element(input).toHaveValue("14");
    await expect.element(input).toHaveFocus();
  }
  expect(onEscape).not.toHaveBeenCalled();

  await userEvent.keyboard("{Escape}");
  expect(onEscape).toHaveBeenCalledOnce();
  await userEvent.tab();
  expect(onCommit).not.toHaveBeenCalled();
});
