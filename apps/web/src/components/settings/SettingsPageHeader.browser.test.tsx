import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import { Button } from "../ui/button";
import { SettingsPageContainer } from "./settingsLayout";
import { SettingsPageFrame } from "./SettingsPageHeader";

it("keeps a page's name, actions and close button in the header", async () => {
  await page.viewport(1000, 700);
  await using screen = await render(
    <SettingsPageFrame pathname="/settings/projects" close={<Button>Close</Button>}>
      <SettingsPageContainer actions={<Button>Add project</Button>}>list</SettingsPageContainer>
    </SettingsPageFrame>,
    { router: "/settings/projects" },
  );
  const header = screen.container.querySelector("header")!;
  expect(header.textContent).toBe("ProjectsAdd projectClose");
  await expect.element(screen.getByRole("heading", { name: "Projects" })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Back" })).not.toBeInTheDocument();
});

it("shows an opened item's name in place of the page's and leads back to the list", async () => {
  await page.viewport(1000, 700);
  const onBack = vi.fn();
  await using screen = await render(
    <SettingsPageFrame pathname="/settings/projects">
      <SettingsPageContainer title="storefront" onBack={onBack}>
        item
      </SettingsPageContainer>
    </SettingsPageFrame>,
    { router: "/settings/projects" },
  );
  await expect.element(screen.getByRole("heading", { name: "storefront" })).toBeVisible();
  await expect.element(screen.getByRole("heading", { name: "Projects" })).not.toBeInTheDocument();
  await screen.getByRole("button", { name: "Back" }).click();
  expect(onBack).toHaveBeenCalledOnce();
});

it("leads back to the list of pages on a phone", async () => {
  await page.viewport(390, 700);
  await using screen = await render(
    <SettingsPageFrame pathname="/settings/general">page</SettingsPageFrame>,
    { router: "/settings/general" },
  );
  await screen.getByRole("button", { name: "Back" }).click();
  await vi.waitFor(() => expect(screen.router?.state.location.pathname).toBe("/settings"));
});

it("leads back from a page that belongs to another one", async () => {
  await page.viewport(1000, 700);
  await using screen = await render(
    <SettingsPageFrame pathname="/settings/open-source-licenses">page</SettingsPageFrame>,
    { router: "/settings/open-source-licenses" },
  );
  await screen.getByRole("button", { name: "Back" }).click();
  await vi.waitFor(() => expect(screen.router?.state.location.pathname).toBe("/settings/about"));
});
