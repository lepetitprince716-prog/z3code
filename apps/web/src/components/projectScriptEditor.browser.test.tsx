import { act, render, type Screen } from "../../test/render";
import { EnvironmentId } from "@t3tools/contracts";
import { StrictMode, useState } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { isMacPlatform } from "~/lib/utils";

const access = vi.hoisted(() => ({ canEdit: true }));

vi.mock(import("~/state/session"), async (original) => ({
  ...(await original()),
  readEnvironmentScope: () => access.canEdit,
  useEnvironmentScope: () => access.canEdit,
}));

import {
  EMPTY_PROJECT_SCRIPT_INPUT,
  ProjectScriptEditorDialog,
  type ProjectScriptEditorRequest,
} from "./projectScriptEditor";

const onSubmit = vi.fn<Parameters<typeof ProjectScriptEditorDialog>[0]["onSubmit"]>();
const onClose = vi.fn();
const onDelete = vi.fn();

const open = (screen: Screen, nextRequest: ProjectScriptEditorRequest) =>
  screen.rerender(
    <StrictMode>
      <ProjectScriptEditorDialog
        environmentId={EnvironmentId.make("test")}
        request={nextRequest}
        scripts={[]}
        onSubmit={onSubmit}
        onClose={onClose}
        onDelete={onDelete}
      />
    </StrictMode>,
  );

function setup() {
  access.canEdit = true;
  onSubmit.mockReset();
  onClose.mockReset();
  onDelete.mockReset();
}

describe("project action editor keybinding capture", () => {
  it("captures modified shortcuts, clears on bare Backspace/Delete, ignores IME composition, and lets bare Escape close", async () => {
    setup();
    await using screen = await render(null);
    await open(screen, { scriptId: null, initial: EMPTY_PROJECT_SCRIPT_INPUT });
    await expect.element(page.getByRole("dialog")).toBeVisible();

    const field = page.getByLabelText("Shortcut");
    await expect.element(field).toHaveAttribute("data-keybinding-capture", "");
    await field.click();
    await expect.element(field).toHaveFocus();

    const isMac = isMacPlatform(navigator.platform);
    const mod = isMac ? "Meta" : "Control";
    await userEvent.keyboard(`{${mod}>}{Backspace}{/${mod}}`);
    await expect.element(field).toHaveValue(isMac ? "⌘⌫" : "Ctrl+Backspace");
    await userEvent.keyboard("{Backspace}");
    await expect.element(field).toHaveValue("");

    await userEvent.keyboard("{Alt>}{Delete}{/Alt}");
    await expect.element(field).toHaveValue(isMac ? "⌥⌦" : "Alt+Delete");
    await userEvent.keyboard("{Delete}");
    await expect.element(field).toHaveValue("");

    await userEvent.keyboard("{Shift>}{Escape}{/Shift}");
    await expect.element(field).toHaveValue(isMac ? "⇧Esc" : "Shift+Esc");
    expect(onClose).not.toHaveBeenCalled();

    for (const composition of [
      { key: "a", isComposing: true },
      { key: "a", isComposing: false, keyCode: 229 },
    ]) {
      const keydown = new KeyboardEvent("keydown", {
        ...composition,
        bubbles: true,
        cancelable: true,
      });
      await act(() => {
        field.element().dispatchEvent(keydown);
      });
      expect(keydown.defaultPrevented).toBe(false);
      await expect.element(field).toHaveValue(isMac ? "⇧Esc" : "Shift+Esc");
    }

    await userEvent.keyboard("{Escape}");
    await expect.element(field).toHaveValue(isMac ? "⇧Esc" : "Shift+Esc");
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("project action editor delete", () => {
  it("names the saved action in the delete confirmation after the name was edited", async () => {
    setup();
    await using screen = await render(null);
    await open(screen, {
      scriptId: "test",
      initial: { ...EMPTY_PROJECT_SCRIPT_INPUT, name: "Test", command: "bun test" },
    });
    await expect.element(page.getByRole("dialog")).toBeVisible();
    const nameField = page.getByLabelText("Name");
    await expect.element(nameField).toHaveValue("Test");
    await nameField.fill("Lint");
    (page.getByRole("button", { name: "Delete", exact: true }).element() as HTMLElement).click();

    await expect.element(page.getByText('Delete script "Test"?')).toBeVisible();
  });
});

it("starts in the name and gives the focus back to the button that opened it", async () => {
  setup();
  function Opener() {
    const [request, setRequest] = useState<ProjectScriptEditorRequest | null>(null);
    return (
      <>
        <button
          type="button"
          onClick={() => setRequest({ scriptId: null, initial: EMPTY_PROJECT_SCRIPT_INPUT })}
        >
          Open
        </button>
        <ProjectScriptEditorDialog
          environmentId={EnvironmentId.make("test")}
          request={request}
          scripts={[]}
          onSubmit={onSubmit}
          onClose={() => setRequest(null)}
          onDelete={onDelete}
        />
      </>
    );
  }
  await using screen = await render(<Opener />);
  const opener = screen.getByRole("button", { name: "Open" });
  await opener.click();
  await expect.element(page.getByLabelText("Name")).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  await expect.element(opener).toHaveFocus();
});

it("says why the fields are closed to a connection that cannot change scripts", async () => {
  setup();
  access.canEdit = false;
  await using screen = await render(null);
  await open(screen, {
    scriptId: "test",
    initial: { ...EMPTY_PROJECT_SCRIPT_INPUT, name: "Test", command: "bun test" },
  });
  await expect
    .element(page.getByText("This connection cannot change project scripts."))
    .toBeVisible();
  await expect.element(page.getByLabelText("Command")).toBeDisabled();
});
