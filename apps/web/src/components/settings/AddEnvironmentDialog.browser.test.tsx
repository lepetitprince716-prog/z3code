import { AsyncResult } from "effect/reactivity";
import type { AtomCommandResult } from "@t3tools/client-runtime/state/runtime";
import { useState } from "react";
import { page, userEvent } from "vite-plus/test/browser";
import { describe, expect, it, vi } from "vite-plus/test";

import { render } from "../../../test/render";
import { AppAtomRegistryProvider } from "../../rpc/atomRegistry";

const mocks = vi.hoisted(() => ({
  connectPairing: vi.fn<(input: unknown) => Promise<AtomCommandResult<EnvironmentId, Error>>>(
    async () => AsyncResult.success(EnvironmentId.make("vm")),
  ),
}));

vi.mock(import("../../state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: ((command: unknown) => command) as never,
}));
vi.mock(import("~/connection/onboarding"), async (original) => ({
  ...(await original()),
  connectPairing: mocks.connectPairing as never,
}));

import { EnvironmentId } from "@t3tools/contracts";
import type { AddEnvironmentPrefill } from "./AddEnvironmentDialog";
import { AddEnvironmentDialog } from "./AddEnvironmentDialog";

function Owner({
  prefill = null,
  onLink,
}: {
  readonly prefill?: AddEnvironmentPrefill | null;
  readonly onLink?: (target: EnvironmentId, address: string) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(prefill !== null);
  const [error, setError] = useState<string | null>(null);
  return (
    <AppAtomRegistryProvider>
      <AddEnvironmentDialog
        open={open}
        prefill={prefill}
        routeTarget={null}
        error={error}
        onOpenChange={setOpen}
        onErrorChange={setError}
        {...(onLink ? { onLink } : {})}
      />
    </AppAtomRegistryProvider>
  );
}

describe("AddEnvironmentDialog", () => {
  it("links a new workstation by default and allows pairing just the browser", async () => {
    const onLink = vi.fn(async () => true);
    await using _screen = await render(<Owner onLink={onLink} />);
    for (const pairOnly of [false, true]) {
      await userEvent.click(page.getByRole("button", { name: "Add workstation" }));
      const dialog = page.getByRole("dialog");
      const option = dialog.getByRole("checkbox", { name: /Send tasks from here/ });
      await expect.element(option).toBeChecked();
      if (pairOnly) await userEvent.click(option);
      await userEvent.fill(
        dialog.getByLabelText("Pairing link or host"),
        "https://desk.example/pair#token=abc",
      );
      await userEvent.click(dialog.getByRole("button", { name: "Add workstation" }));
      await expect.element(dialog).not.toBeInTheDocument();
    }
    expect(onLink).toHaveBeenCalledExactlyOnceWith(
      EnvironmentId.make("vm"),
      "https://desk.example/",
    );
  });

  it("pairs with a machine chosen elsewhere only if it answers as that machine", async () => {
    mocks.connectPairing.mockClear();
    const vm = EnvironmentId.make("vm");
    await using _screen = await render(
      <Owner prefill={{ environmentId: vm, label: "vm", host: "vm.example.ts.net" }} />,
    );

    await userEvent.fill(page.getByPlaceholder("PAIRCODE"), "PAIRCODE");
    await userEvent.click(
      page.getByRole("dialog").getByRole("button", { name: "Add workstation" }),
    );

    await vi.waitFor(() => expect(mocks.connectPairing).toHaveBeenCalledOnce());
    expect(mocks.connectPairing.mock.calls[0]![0]).toMatchObject({ expectedEnvironmentId: vm });
  });

  it("keeps the workstation's HTTP address and saves its name only on this device", async () => {
    mocks.connectPairing.mockClear();
    await using _screen = await render(<Owner />);
    await userEvent.click(page.getByRole("button", { name: "Add workstation" }));
    const dialog = page.getByRole("dialog");
    await userEvent.fill(
      dialog.getByLabelText("Pairing link or host"),
      "http://office.test:3737/pair#token=abc",
    );
    await userEvent.fill(dialog.getByLabelText("Name on this device"), "  Workbench  ");
    await expect.element(dialog.getByText(/HTTP connection is not encrypted/)).toBeVisible();
    await userEvent.click(dialog.getByRole("button", { name: "Add workstation" }));
    await vi.waitFor(() => expect(mocks.connectPairing).toHaveBeenCalledOnce());
    expect(mocks.connectPairing.mock.calls[0]![0]).toMatchObject({
      host: "http://office.test:3737",
      pairingCode: "abc",
      localName: "Workbench",
    });
  });
});
