import { describe, expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { requestConfirmDialog, resetConfirmDialogForTests } from "~/confirmDialog";
import { act, render } from "../../../test/render";
import { ConfirmDialogHost } from "../ConfirmDialogHost";
import { CommandDialog, CommandDialogPopup } from "./command";
import { Dialog, DialogPopup } from "./dialog";

it("names the action on the button that confirms", async () => {
  resetConfirmDialogForTests();
  await using _screen = await render(<ConfirmDialogHost />);
  let confirmation: Promise<boolean> | undefined;
  await act(() => {
    confirmation = requestConfirmDialog("Delete the project?", {
      variant: "destructive",
      confirmLabel: "Delete",
    });
  });
  await expect
    .element(page.getByRole("button", { name: "Confirm", exact: true }))
    .not.toBeInTheDocument();
  await userEvent.keyboard("{Tab}");
  await expect.element(page.getByRole("button", { name: "Delete", exact: true })).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect(confirmation).resolves.toBe(true);
});

it("moves focus to the neighbor when the confirmed action removes the row that asked", async () => {
  resetConfirmDialogForTests();
  const rows = (names: ReadonlyArray<string>) => (
    <>
      <button type="button">Elsewhere</button>
      <ul data-slot="settings-group">
        {names.map((name) => (
          <li key={name}>
            <button type="button">{name}</button>
          </li>
        ))}
      </ul>
      <ConfirmDialogHost />
    </>
  );
  await using screen = await render(rows(["First", "Second", "Third"]));
  await act(() => {
    page.getByRole("button", { name: "Second" }).element().focus();
  });
  let confirmation: Promise<boolean> | undefined;
  await act(() => {
    confirmation = requestConfirmDialog("Remove it?", { initialFocus: "confirm" });
  });
  await expect.element(page.getByRole("button", { name: "Confirm" })).toHaveFocus();
  await screen.rerender(rows(["First", "Third"]));
  await userEvent.keyboard("{Enter}");
  await expect(confirmation).resolves.toBe(true);
  await expect.element(page.getByRole("button", { name: "Third" })).toHaveFocus();
});

describe("dialog initial focus", () => {
  it.each([
    {
      label: "destructive opt-in",
      options: { variant: "destructive", initialFocus: "confirm" },
      focused: "Cancel",
      confirmed: false,
    },
    { label: "opt-in", options: { initialFocus: "confirm" }, focused: "Confirm", confirmed: true },
  ] as const)(
    "focuses $focused for a $label confirmation",
    async ({ options, focused, confirmed }) => {
      resetConfirmDialogForTests();
      await using _screen = await render(<ConfirmDialogHost />);
      let confirmation: Promise<boolean> | undefined;
      await act(() => {
        confirmation = requestConfirmDialog("Continue?", options);
      });

      await expect.element(page.getByRole("button", { name: focused, exact: true })).toHaveFocus();
      await userEvent.keyboard("{Enter}");
      await expect(confirmation).resolves.toBe(confirmed);
    },
  );
});

it("dims the dialog behind a command dialog", async () => {
  await using _screen = await render(
    <Dialog defaultOpen>
      <DialogPopup aria-label="Settings">
        <CommandDialog defaultOpen>
          <CommandDialogPopup aria-label="Choose an icon">Icons</CommandDialogPopup>
        </CommandDialog>
      </DialogPopup>
    </Dialog>,
  );

  await expect.element(page.getByRole("dialog", { name: "Choose an icon" })).toBeVisible();
  expect(document.querySelector('[data-slot="command-dialog-backdrop"]')).not.toBeNull();
});
