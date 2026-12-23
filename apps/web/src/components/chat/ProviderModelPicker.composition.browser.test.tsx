import {
  ProviderDriverKind,
  ProviderInstanceId,
  type ResolvedKeybindingsConfig,
  type ServerProvider,
} from "@t3tools/contracts";
import { useState } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { act, render } from "../../../test/render";
import { ComposerEffortColumn } from "./ComposerModelEffort";
import { deriveProviderInstanceEntries } from "../../providerInstances";
import { ProviderModelPicker } from "./ProviderModelPicker";

const instanceId = ProviderInstanceId.make("codex");
const otherInstanceId = ProviderInstanceId.make("claudeAgent");

const readyProvider = (id: ProviderInstanceId): ServerProvider => ({
  instanceId: id,
  driver: ProviderDriverKind.make(id),
  enabled: true,
  installed: true,
  version: null,
  status: "ready",
  auth: { status: "authenticated" },
  checkedAt: "2026-01-01T00:00:00.000Z",
  models: [],
  slashCommands: [],
  skills: [],
});

function Picker({
  keybindings = [],
  docked,
  activeInstanceId = instanceId,
  lockedProvider = null,
}: {
  keybindings?: ResolvedKeybindingsConfig;
  docked?: boolean;
  activeInstanceId?: ProviderInstanceId;
  lockedProvider?: ProviderDriverKind | null;
}) {
  const [model, setModel] = useState("original");
  return (
    <>
      <output aria-label="Selected model">{model}</output>
      <ProviderModelPicker
        environmentId={null}
        activeInstanceId={activeInstanceId}
        model={model}
        lockedProvider={lockedProvider}
        instanceEntries={deriveProviderInstanceEntries([
          readyProvider(instanceId),
          readyProvider(otherInstanceId),
        ])}
        keybindings={keybindings}
        modelOptionsByInstance={
          new Map([
            [
              instanceId,
              [
                { slug: "original", name: "Original model" },
                { slug: "target", name: "Target model" },
              ],
            ],
            [otherInstanceId, [{ slug: "other", name: "Other model" }]],
          ])
        }
        triggerAriaLabel="Choose model"
        effortColumn={docked ? <ComposerEffortColumn traits={null} /> : undefined}
        onInstanceModelChange={(_, selected) => setModel(selected)}
      />
    </>
  );
}

it("draws no effort column for a model without levels", async () => {
  const { innerWidth, innerHeight } = window;
  await using _viewport = {
    [Symbol.asyncDispose]: () => page.viewport(innerWidth, innerHeight),
  };
  await page.viewport(390, 844);
  await using screen = await render(<Picker docked />);
  const trigger = screen.getByRole("button", { name: "Choose model" });
  await trigger.click();
  const search = page.getByPlaceholder("Search models…");
  await expect.element(search).toBeVisible();
  const list = search.element().closest("[data-model-picker-content]")!;
  expect(document.querySelector("[data-model-picker-effort]")).toBeNull();
  expect(list.clientWidth).toBeGreaterThan(window.innerWidth * 0.8);
  expect(list.clientWidth).toBeLessThanOrEqual(window.innerWidth);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  expect(document.body.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  await userEvent.keyboard("{Escape}");
  await expect.element(trigger).toHaveFocus();
});

it.each([
  { width: 844, height: 390 },
  { width: 1280, height: 600 },
])("keeps the whole picker inside a $width by $height window", async ({ width, height }) => {
  const { innerWidth, innerHeight } = window;
  await using _viewport = {
    [Symbol.asyncDispose]: () => page.viewport(innerWidth, innerHeight),
  };
  await page.viewport(width, height);
  await using screen = await render(
    <div style={{ position: "fixed", top: "60%", right: 40 }}>
      <Picker docked />
    </div>,
  );
  await screen.getByRole("button", { name: "Choose model" }).click();
  await expect.element(page.getByPlaceholder("Search models…")).toBeVisible();
  const content = document.querySelector("[data-model-picker-content]")!;
  const popup = content.closest("[data-slot=popover-popup]") ?? content;
  await vi.waitFor(() => {
    const { top, bottom } = popup.getBoundingClientRect();
    expect(top).toBeGreaterThanOrEqual(0);
    expect(bottom).toBeLessThanOrEqual(window.innerHeight);
  });
});

it("keeps a model with a favorite button as high as a row of text", async () => {
  const { innerWidth, innerHeight } = window;
  await using _viewport = {
    [Symbol.asyncDispose]: () => page.viewport(innerWidth, innerHeight),
  };
  await page.viewport(1280, 800);
  await using screen = await render(<Picker />);
  await screen.getByRole("button", { name: "Choose model" }).click();
  const row = page.getByRole("option", { name: /Original model/ });
  await expect.element(row).toBeVisible();
  expect((row.element() as HTMLElement).offsetHeight).toBe(28);
});

it("closes on Escape from a model's favorite button", async () => {
  await using screen = await render(<Picker />);
  await screen.getByRole("button", { name: "Choose model" }).click();
  const star = page.getByRole("button", { name: "Add to favorites" }).first();
  await expect.element(star).toBeInTheDocument();
  await act(() => (star.element() as HTMLElement).focus());
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByPlaceholder("Search models…")).not.toBeInTheDocument();
});

it("dims the providers a started thread cannot move to", async () => {
  await using screen = await render(
    <Picker
      activeInstanceId={otherInstanceId}
      lockedProvider={ProviderDriverKind.make("claudeAgent")}
    />,
  );
  await screen.getByRole("button", { name: "Choose model" }).click();
  const locked = page.getByRole("button", { name: /Codex/ });
  await expect.element(locked).toHaveAttribute("aria-disabled", "true");
  expect(Number(getComputedStyle(locked.element()).opacity)).toBeLessThan(1);
  expect(getComputedStyle(locked.element()).cursor).toBe("not-allowed");
});

it("lists the provider in use until another one is picked", async () => {
  await using screen = await render(<Picker />);
  await screen.getByRole("button", { name: "Choose model" }).click();
  await expect.element(page.getByRole("option", { name: /Original model/ })).toBeVisible();

  await screen.rerender(<Picker activeInstanceId={otherInstanceId} />);
  await expect.element(page.getByRole("option", { name: /Other model/ })).toBeVisible();
  await expect
    .element(page.getByRole("option", { name: /Original model/ }))
    .not.toBeInTheDocument();

  await page.getByRole("button", { name: "Codex" }).click();
  await expect.element(page.getByRole("option", { name: /Original model/ })).toBeVisible();
});

it("keeps composition keys out of model selection and dismissal", async () => {
  await using screen = await render(<Picker />);
  await page.getByRole("button", { name: "Choose model" }).click();
  const search = page.getByPlaceholder("Search models…");
  await search.fill("Target");
  await expect.element(page.getByRole("option", { name: /Target model/ })).toBeVisible();

  for (const nativeEvent of [{ isComposing: true }, { keyCode: 229 }]) {
    for (const key of ["Enter", "Escape"]) {
      const event = new KeyboardEvent("keydown", {
        key,
        ...nativeEvent,
        bubbles: true,
        cancelable: true,
      });
      await act(() => search.element().dispatchEvent(event));
      expect(event.defaultPrevented).toBe(false);
      await expect.element(search).toBeVisible();
      await expect
        .element(screen.getByRole("status", { name: "Selected model" }))
        .toHaveTextContent("original");
    }
  }

  await userEvent.keyboard("{Enter}");
  await expect.element(search).not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("status", { name: "Selected model" }))
    .toHaveTextContent("target");
  await page.getByRole("button", { name: "Choose model" }).click();
  await expect.element(search).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(search).not.toBeInTheDocument();
});
