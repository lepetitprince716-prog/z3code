import { ConnectionTransientError } from "@t3tools/client-runtime/connection";
import * as Cause from "effect/Cause";
import { AsyncResult } from "effect/reactivity";
import type { AtomCommandResult } from "@t3tools/client-runtime/state/runtime";
import { useState } from "react";
import { page, userEvent } from "vite-plus/test/browser";
import { describe, expect, it, vi } from "vite-plus/test";

import "~/index.css";
import { render } from "../../../test/render";
import { AppAtomRegistryProvider } from "../../rpc/atomRegistry";

const mocks = vi.hoisted(() => ({
  remove: vi.fn(async (_origins: readonly string[]) => {}),
  includes: vi.fn((_origin: string) => true),
  add: vi.fn(async (_origin: string) => false),
  connectPairing: vi.fn<(input: unknown) => Promise<AtomCommandResult<EnvironmentId, Error>>>(
    async () => AsyncResult.success(EnvironmentId.make("vm")),
  ),
}));

vi.mock(import("./useWorkstationDirectory"), async (original) => ({
  ...(await original()),
  useWorkstationDirectory: () => ({
    ready: true,
    includes: mocks.includes,
    add: mocks.add,
    remove: mocks.remove,
  }),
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
import type { AddEnvironmentError, AddEnvironmentPrefill } from "./AddEnvironmentDialog";
import { AddEnvironmentDialog } from "./AddEnvironmentDialog";

function Owner({
  prefill = null,
  onLink,
}: {
  readonly prefill?: AddEnvironmentPrefill | null;
  readonly onLink?: (target: EnvironmentId, address: string) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(prefill !== null);
  const [error, setError] = useState<AddEnvironmentError | null>(null);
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
  it("sends only the origin to the page server and never pairs when the update fails", async () => {
    mocks.includes.mockReturnValueOnce(false);
    mocks.connectPairing.mockClear();
    await using _screen = await render(<Owner />);
    await userEvent.click(page.getByRole("button", { name: "Add workstation" }));
    const dialog = page.getByRole("dialog");
    await userEvent.fill(
      dialog.getByLabelText("Pairing link or address"),
      "https://desk.example:3737/pair#token=abc",
    );
    await userEvent.fill(dialog.getByLabelText("Name on this device"), "Local name");
    await userEvent.click(dialog.getByRole("button", { name: "Add workstation" }));
    await expect.element(dialog.getByText(/Couldn't allow this address/)).toBeVisible();
    expect(mocks.add).toHaveBeenCalledExactlyOnceWith("https://desk.example:3737");
    expect(mocks.connectPairing).not.toHaveBeenCalled();
    expect(sessionStorage.getItem("z3connect:pair")).toBeNull();
  });

  it("says that an address cannot be reached and keeps the original error behind Details", async () => {
    const original = "Failed to fetch http://desk.example/ (transport error).";
    mocks.connectPairing.mockResolvedValueOnce(
      AsyncResult.failure(
        Cause.fail(new ConnectionTransientError({ reason: "network", detail: original })),
      ),
    );
    await using _screen = await render(<Owner />);
    await userEvent.click(page.getByRole("button", { name: "Add workstation" }));
    const dialog = page.getByRole("dialog");
    await userEvent.fill(
      dialog.getByLabelText("Pairing link or address"),
      "https://desk.example/pair#token=abc",
    );
    await userEvent.click(dialog.getByRole("button", { name: "Add workstation" }));

    await expect.element(dialog.getByText(/cannot reach that address/)).toBeVisible();
    await expect.element(page.getByText(original)).not.toBeInTheDocument();
    await userEvent.click(dialog.getByRole("button", { name: "Details" }));
    await expect.element(dialog.getByText(original)).toBeVisible();
  });

  it("submits on Enter and puts the cursor where something is missing or wrong", async () => {
    mocks.connectPairing.mockClear();
    mocks.connectPairing.mockResolvedValueOnce(
      AsyncResult.failure(
        Cause.fail(new ConnectionTransientError({ reason: "network", detail: "refused" })),
      ),
    );
    await using _screen = await render(<Owner />);
    await userEvent.click(page.getByRole("button", { name: "Add workstation" }));
    const dialog = page.getByRole("dialog");
    const address = dialog.getByLabelText("Pairing link or address");
    const code = dialog.getByLabelText("Pairing code");

    await userEvent.fill(address, "https://desk.example");
    await userEvent.keyboard("{Enter}");
    await expect.element(dialog.getByText("Enter a pairing code.")).toBeVisible();
    await expect.element(code).toHaveFocus();
    expect(mocks.connectPairing).not.toHaveBeenCalled();

    await userEvent.fill(code, "abc");
    await userEvent.keyboard("{Enter}");
    await expect.element(dialog.getByText(/cannot reach that address/)).toBeVisible();
    await expect.element(address).toHaveFocus();
  });

  it("consumes a pairing code once after reload and preserves the route and link choice", async () => {
    const onLink = vi.fn(async () => true);
    mocks.add.mockClear();
    mocks.connectPairing.mockClear();
    sessionStorage.setItem(
      "z3connect:pair",
      JSON.stringify({
        host: "http://office.test:3737",
        pairingCode: "abc",
        localName: "",
        route: { environmentId: "vm", label: "Workshop" },
        prefill: null,
        sendTasks: false,
      }),
    );
    await using _screen = await render(<Owner onLink={onLink} />);
    await vi.waitFor(() =>
      expect(mocks.connectPairing).toHaveBeenCalledExactlyOnceWith({
        host: "http://office.test:3737",
        pairingCode: "abc",
        expectedEnvironmentId: EnvironmentId.make("vm"),
      }),
    );
    expect(sessionStorage.getItem("z3connect:pair")).toBeNull();
    expect(onLink).not.toHaveBeenCalled();
    expect(mocks.add).not.toHaveBeenCalled();
  });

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
        dialog.getByLabelText("Pairing link or address"),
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
      dialog.getByLabelText("Pairing link or address"),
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
