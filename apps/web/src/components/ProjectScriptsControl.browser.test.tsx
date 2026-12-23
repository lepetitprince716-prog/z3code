import { EnvironmentId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

const access = vi.hoisted(() => ({ canEdit: true }));
vi.mock(import("~/state/session"), async (original) => ({
  ...(await original()),
  readEnvironmentScope: () => access.canEdit,
  useEnvironmentScope: () => access.canEdit,
}));

import { render } from "../../test/render";
import ProjectScriptsControl from "./ProjectScriptsControl";

const control = () => (
  <ProjectScriptsControl
    environmentId={EnvironmentId.make("test")}
    displayMode="panel"
    scripts={[]}
    fileScripts={[{ name: "Test", command: "bun test" }]}
    onAddScript={vi.fn()}
    onUpdateScript={vi.fn()}
    onDeleteScript={vi.fn()}
  />
);

it("does not open the script form for a connection that cannot change scripts", async () => {
  access.canEdit = false;
  await using _screen = await render(control());
  const add = page.getByRole("button", { name: "Add project script" });
  await expect.element(add).toHaveAttribute("aria-disabled", "true");
  await userEvent.tab();
  await expect.element(add).toHaveFocus();
  await expect
    .element(page.getByText("This connection cannot change project scripts."))
    .toBeVisible();
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
});
