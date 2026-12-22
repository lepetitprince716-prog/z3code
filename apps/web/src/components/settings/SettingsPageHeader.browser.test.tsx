import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import { Button } from "../ui/button";
import { SettingsPageContainer, SettingsSection } from "./settingsLayout";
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

it.each([1000, 390])("cuts a long name instead of moving the buttons at %i px", async (width) => {
  await page.viewport(width, 700);
  await using screen = await render(
    <SettingsPageFrame pathname="/settings/projects" close={<Button>Close</Button>}>
      <SettingsPageContainer title={"storefront ".repeat(30)} onBack={() => {}}>
        item
      </SettingsPageContainer>
    </SettingsPageFrame>,
    { router: "/settings/projects" },
  );
  const header = screen.container.querySelector("header")!.getBoundingClientRect();
  const close = screen.getByRole("button", { name: "Close" }).element().getBoundingClientRect();
  const back = screen.getByRole("button", { name: "Back" }).element().getBoundingClientRect();
  expect(header.height).toBe(56);
  expect(header.right - close.right).toBeLessThan(20);
  expect(close.top + close.height / 2).toBeCloseTo(back.top + back.height / 2, 0);
});

it("keeps a hidden heading far down the page from stretching the frame", async () => {
  await using _screen = await render(
    <div data-testid="frame" className="relative flex h-64 flex-col overflow-hidden">
      <SettingsPageContainer>
        <div className="h-[600px] shrink-0" />
        <SettingsSection title="General" hideTitle>
          rows
        </SettingsSection>
      </SettingsPageContainer>
    </div>,
  );
  const frame = page.getByTestId("frame").element();
  expect(frame.scrollHeight).toBe(frame.clientHeight);
});
