import { EnvironmentId, InstructionFileId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import { InstructionFileEditor } from "./InstructionsSettings";

it("asks before Escape throws away what was typed", async () => {
  const onClose = vi.fn();
  await using _screen = await render(
    <InstructionFileEditor
      target={{ environmentId: EnvironmentId.make("laptop"), projectId: undefined }}
      file={{
        id: InstructionFileId.make("agents"),
        path: "~/AGENTS.md",
        scope: "user",
        exists: false,
        editable: true,
        previous: false,
        styleBlock: false,
        tools: [],
      }}
      styleBlock={false}
      peers={[]}
      onClose={onClose}
      onSaved={vi.fn()}
    />,
  );
  await expect.element(page.getByRole("textbox")).toHaveFocus();

  await userEvent.keyboard("Run the tests.{Escape}");
  await expect.element(page.getByText("Discard your changes?")).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Keep editing" })).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByRole("textbox")).toHaveFocus();
  await expect.element(page.getByRole("textbox")).toHaveValue("Run the tests.");
  expect(onClose).not.toHaveBeenCalled();

  await userEvent.keyboard("{Escape}");
  await page.getByRole("button", { name: "Discard", exact: true }).click();
  expect(onClose).toHaveBeenCalledOnce();
});
