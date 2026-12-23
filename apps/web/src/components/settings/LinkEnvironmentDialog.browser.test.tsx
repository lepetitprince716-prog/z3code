import { ANOTHER_ADDRESS } from "@t3tools/client-runtime/link-request";
import { EnvironmentId } from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import * as Option from "effect/Option";
import { AsyncResult } from "effect/reactivity";
import { page, userEvent } from "vite-plus/test/browser";
import { describe, expect, it, vi } from "vite-plus/test";

import "~/index.css";
import { render } from "../../../test/render";
import { AppAtomRegistryProvider } from "../../rpc/atomRegistry";

const mocks = vi.hoisted(() => ({
  scoped: false,
  machines: [{ environmentId: "nucbox", label: "nucbox", displayUrl: "http://nucbox:3737" }],
  update: vi.fn(),
  link: vi.fn(async (_request: unknown): Promise<unknown> => undefined),
}));

vi.mock(import("~/state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: (() => mocks.link) as never,
}));
vi.mock(import("~/state/peerLinks"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    useLinkableMachines: (() => []) as never,
    useLinkBackOffers: (() => ({ source: null, offerFor: () => ({ kind: "none" }) })) as never,
  };
});
vi.mock(import("~/state/environments"), async (original) => ({
  ...(await original()),
  useEnvironment: ((environmentId: string | null) =>
    environmentId === "nucbox" ? { environmentId, label: "nucbox" } : null) as never,
  useEnvironments: (() => ({
    environments: mocks.machines.map((machine) => ({
      ...machine,
      connection: { phase: "connected" },
      serverConfig: { environment: { capabilities: { peerLinks: true } }, settings: {} },
    })),
  })) as never,
}));
vi.mock(import("../../hooks/useSettings"), async (original) => ({
  ...(await original()),
  useUpdateEnvironmentSettings: (() => mocks.update) as never,
}));
vi.mock(import("~/state/session"), async (original) => ({
  ...(await original()),
  usePreparedConnection: (() => Option.none()) as never,
  useEnvironmentScope: (() => mocks.scoped) as never,
}));

import {
  LinkEnvironmentDialog,
  type LinkEnvironmentPrefill,
  WorkstationLinkSettings,
} from "./LinkedEnvironmentsSettings";

const sourceId = EnvironmentId.make("mac");
const vmId = EnvironmentId.make("vm");

function renderDialog(prefill: Partial<LinkEnvironmentPrefill> = {}) {
  mocks.link.mockReset();
  // Settles as a cancelled link, so the dialog stays quiet once the request is seen.
  mocks.link.mockResolvedValue(AsyncResult.failure(Cause.interrupt()));
  return render(
    <AppAtomRegistryProvider>
      <LinkEnvironmentDialog
        environmentId={sourceId}
        open
        onOpenChange={() => {}}
        prefill={{
          choice: ANOTHER_ADDRESS,
          address: "https://vm.example.ts.net",
          expected: { environmentId: vmId, label: "vm" },
          ...prefill,
        }}
      />
    </AppAtomRegistryProvider>,
  );
}

const linkInput = () =>
  (mocks.link.mock.calls[0]![0] as { readonly input: Record<string, unknown> }).input;

describe("LinkEnvironmentDialog", () => {
  it("links a map machine at its reported address only if that address answers as it", async () => {
    await using _screen = await renderDialog();

    await userEvent.fill(page.getByRole("textbox", { name: "Pairing code" }), "CODE");
    await userEvent.click(page.getByRole("button", { name: "Link", exact: true }));

    await vi.waitFor(() => expect(mocks.link).toHaveBeenCalledOnce());
    expect(linkInput()).toMatchObject({
      url: "https://vm.example.ts.net",
      expectedEnvironmentId: vmId,
      expectedLabel: "vm",
    });
  });

  it("still names the map machine when its address only gains surrounding spaces", async () => {
    await using _screen = await renderDialog();

    await userEvent.fill(
      page.getByRole("textbox", { name: /^Address/ }),
      " https://vm.example.ts.net ",
    );
    await userEvent.fill(page.getByRole("textbox", { name: "Pairing code" }), "CODE");
    await userEvent.click(page.getByRole("button", { name: "Link", exact: true }));

    await vi.waitFor(() => expect(mocks.link).toHaveBeenCalledOnce());
    expect(linkInput()).toMatchObject({ expectedEnvironmentId: vmId });
  });

  it("links again at every address the source saved, with a code from that machine", async () => {
    const saved = {
      address: "https://vm.lan",
      alternateAddresses: ["https://vm.example.ts.net"],
    };
    {
      await using _screen = await renderDialog(saved);
      await userEvent.fill(page.getByRole("textbox", { name: "Pairing code" }), "CODE");
      await userEvent.click(page.getByRole("button", { name: "Link", exact: true }));
      await vi.waitFor(() => expect(mocks.link).toHaveBeenCalledOnce());
      expect(linkInput()).toMatchObject({
        url: "https://vm.lan",
        alternateUrls: ["https://vm.example.ts.net"],
        expectedEnvironmentId: vmId,
        pairingCode: "CODE",
      });
    }
  });

  it("links a typed address alone", async () => {
    await using _screen = await renderDialog();

    await userEvent.fill(page.getByRole("textbox", { name: /^Address/ }), "https://other.example");
    await userEvent.fill(page.getByRole("textbox", { name: "Pairing code" }), "CODE");
    await userEvent.click(page.getByRole("button", { name: "Link", exact: true }));

    await vi.waitFor(() => expect(mocks.link).toHaveBeenCalledOnce());
    expect(linkInput()).toMatchObject({ url: "https://other.example" });
    expect(linkInput()).not.toHaveProperty("expectedEnvironmentId");
  });
});

describe("WorkstationLinkSettings", () => {
  it.each([true, false])(
    "lets only a client that may save settings allow links (%s)",
    async (scoped) => {
      mocks.scoped = scoped;
      mocks.update.mockReset();
      await using screen = await render(
        <AppAtomRegistryProvider>
          <WorkstationLinkSettings />
        </AppAtomRegistryProvider>,
      );
      mocks.scoped = false;
      const toggle = screen.getByRole("switch", { includeHidden: true });
      expect(toggle.element().closest("[inert]") === null).toBe(scoped);
      if (!scoped) return;
      await userEvent.click(toggle);
      expect(mocks.update).toHaveBeenCalledWith({ linkedEnvironmentsEnabled: true });
    },
  );

  it("tells workstations with the same name apart by their address", async () => {
    const before = mocks.machines;
    mocks.machines = [
      { environmentId: "a", label: "Studio", displayUrl: "http://desk:3737" },
      { environmentId: "b", label: "Studio", displayUrl: "http://attic:3737" },
    ];
    using _machines = { [Symbol.dispose]: () => void (mocks.machines = before) };
    await using screen = await render(
      <AppAtomRegistryProvider>
        <WorkstationLinkSettings />
        <LinkEnvironmentDialog
          environmentId={EnvironmentId.make("a")}
          open
          onOpenChange={() => {}}
        />
      </AppAtomRegistryProvider>,
    );
    await expect
      .element(page.getByText("Link Studio · desk:3737 to another workstation"))
      .toBeVisible();
    await expect.element(screen.getByText("Studio · desk:3737", { exact: true })).toBeVisible();
    await expect.element(screen.getByText("Studio · attic:3737", { exact: true })).toBeVisible();
  });
});
