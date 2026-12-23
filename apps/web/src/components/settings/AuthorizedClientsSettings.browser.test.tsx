import { AuthSessionId, AuthStandardClientScopes, EnvironmentId } from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import { PAIRING_PRESETS } from "./ConnectionsSettings.logic";
import { ConfirmDialogHost } from "../ConfirmDialogHost";
import {
  AuthorizedClientsHeaderAction,
  PairingClientsList,
  RevokeOtherClientsButton,
} from "./AuthorizedClientsSettings";

const localId = EnvironmentId.make("local");

const state = vi.hoisted(() => ({
  createPairingCredential: vi.fn(),
}));

vi.mock(import("../../state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: (() => state.createPairingCredential) as never,
}));
vi.mock(import("~/state/session"), async (original) => ({
  ...(await original()),
  readEnvironmentScope: (() => true) as never,
}));

const sessions = (["current", "phone", "tablet"] as const).map((id) => ({
  sessionId: AuthSessionId.make(id),
  subject: id,
  scopes: [],
  method: "browser-session-cookie" as const,
  client: { label: id, deviceType: "mobile" as const },
  issuedAt: "2026-12-01T09:00:00.000Z",
  expiresAt: "2027-12-01T09:00:00.000Z",
  lastConnectedAt: "2026-12-01T09:00:00.000Z",
  connected: false,
  current: id === "current",
}));

describe("PairingClientsList", () => {
  it.each([true, false])(
    "offers Revoke only to a client that may use it (%s)",
    async (canRevoke) => {
      await using screen = await render(
        <PairingClientsList
          servedByEnvironment
          isLoading={false}
          pairingLinks={[]}
          createdPairingCredentials={new Map()}
          sharedPairingLinkId={null}
          clientSessions={sessions}
          revokingPairingLinkId={null}
          revokingClientSessionId={null}
          onRevokePairingLink={() => {}}
          onRevokeClientSession={() => {}}
          canRevoke={canRevoke}
        />,
      );
      await expect.element(screen.getByText("tablet")).toBeVisible();
      expect(screen.getByRole("button", { name: "Revoke" }).elements()).toHaveLength(
        canRevoke ? 2 : 0,
      );
    },
  );
});

describe("revoking one device or link", () => {
  it("asks once, by name, even when Revoke is pressed twice", async () => {
    const onRevokeClient = vi.fn();
    const onRevokeLink = vi.fn();
    await using screen = await render(
      <>
        <PairingClientsList
          servedByEnvironment
          isLoading={false}
          pairingLinks={[
            {
              id: "link",
              scopes: [],
              subject: "link",
              label: "Kitchen screen",
              createdAt: "2026-12-01T09:00:00.000Z",
              expiresAt: "2999-12-01T09:00:00.000Z",
            },
          ]}
          createdPairingCredentials={new Map()}
          sharedPairingLinkId={null}
          clientSessions={sessions}
          revokingPairingLinkId={null}
          revokingClientSessionId={null}
          onRevokePairingLink={onRevokeLink}
          onRevokeClientSession={onRevokeClient}
          canRevoke
        />
        <ConfirmDialogHost />
      </>,
    );
    const dialog = page.getByRole("alertdialog");
    const revoke = screen.getByRole("button", { name: "Revoke" });

    await userEvent.dblClick(revoke.nth(1));
    await expect.element(dialog.getByText("Revoke the access of “phone”?")).toBeVisible();
    expect(onRevokeClient).not.toHaveBeenCalled();
    await userEvent.click(dialog.getByRole("button", { name: "Revoke", exact: true }));
    await vi.waitFor(() => expect(onRevokeClient).toHaveBeenCalledExactlyOnceWith("phone"));
    await expect.element(dialog).not.toBeInTheDocument();

    await userEvent.click(revoke.nth(0));
    await expect
      .element(dialog.getByText("Revoke the pairing link “Kitchen screen”?"))
      .toBeVisible();
    await userEvent.click(dialog.getByRole("button", { name: "Cancel" }));
    await expect.element(dialog).not.toBeInTheDocument();
    expect(onRevokeLink).not.toHaveBeenCalled();
  });
});

describe("RevokeOtherClientsButton", () => {
  it("names how many devices lose access before it revokes them", async () => {
    const onRevoke = vi.fn();
    await using screen = await render(
      <>
        <RevokeOtherClientsButton
          clientSessions={sessions}
          isRevoking={false}
          onRevoke={onRevoke}
        />
        <ConfirmDialogHost />
      </>,
    );
    const revoke = screen.getByRole("button", { name: "Revoke others" });
    const dialog = page.getByRole("alertdialog");
    await userEvent.click(revoke);
    await expect.element(dialog.getByText("Revoke the access of 2 other devices?")).toBeVisible();
    await userEvent.click(dialog.getByRole("button", { name: "Cancel" }));
    await expect.element(dialog).not.toBeInTheDocument();
    expect(onRevoke).not.toHaveBeenCalled();

    await userEvent.click(revoke);
    await userEvent.click(dialog.getByRole("button", { name: "Revoke", exact: true }));
    await vi.waitFor(() => expect(onRevoke).toHaveBeenCalledOnce());
  });
});

describe("AuthorizedClientsHeaderAction", () => {
  it("creates the link when Enter is pressed in the client label field", async () => {
    state.createPairingCredential.mockReset();
    state.createPairingCredential.mockReturnValue(new Promise(() => {}));
    await using screen = await render(
      <AuthorizedClientsHeaderAction
        environmentId={localId}
        onPairingLinkCreated={() => {}}
        delegatableScopes={[...AuthStandardClientScopes]}
      />,
    );
    await screen.getByRole("button", { name: "Create link" }).click();
    const label = screen.getByPlaceholder("e.g. Living room iPad");
    await expect.element(label).toHaveFocus();
    await userEvent.keyboard("iPad{Enter}");

    await vi.waitFor(() => expect(state.createPairingCredential).toHaveBeenCalledTimes(1));
    expect(state.createPairingCredential).toHaveBeenCalledWith(
      expect.objectContaining({ input: expect.objectContaining({ label: "iPad" }) }),
    );
  });

  it("forgets the name and the access level after Cancel", async () => {
    await using screen = await render(
      <AuthorizedClientsHeaderAction
        environmentId={localId}
        onPairingLinkCreated={() => {}}
        delegatableScopes={[...AuthStandardClientScopes]}
      />,
    );
    const open = screen.getByRole("button", { name: "Create link" });
    await open.click();
    const dialog = page.getByRole("dialog");
    await userEvent.fill(dialog.getByPlaceholder("e.g. Living room iPad"), "Old tablet");
    await dialog.getByRole("radio", { name: /^Read only/ }).click();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect.element(dialog).not.toBeInTheDocument();

    await open.click();
    await expect.element(dialog.getByPlaceholder("e.g. Living room iPad")).toHaveValue("");
    await expect.element(dialog.getByRole("radio", { name: /^Standard/ })).toBeChecked();
  });

  it("offers whole access levels first and lists single permissions only on request", async () => {
    state.createPairingCredential.mockReset();
    state.createPairingCredential.mockReturnValue(new Promise(() => {}));
    await using screen = await render(
      <AuthorizedClientsHeaderAction
        environmentId={localId}
        onPairingLinkCreated={() => {}}
        delegatableScopes={[...AuthStandardClientScopes]}
      />,
    );
    await screen.getByRole("button", { name: "Create link" }).click();
    const dialog = page.getByRole("dialog");
    await expect.element(dialog.getByRole("radio", { name: /^Standard/ })).toBeChecked();
    expect(dialog.getByRole("checkbox").elements()).toHaveLength(0);

    await dialog.getByRole("radio", { name: /^Read only/ }).click();
    await dialog.getByRole("radio", { name: /^Choose permissions/ }).click();
    // The list starts from the level that was selected.
    await expect.element(dialog.getByRole("checkbox", { name: /^View workstation/ })).toBeChecked();
    await expect
      .element(dialog.getByRole("checkbox", { name: /^Manage threads and projects/ }))
      .not.toBeChecked();

    await dialog.getByRole("radio", { name: /^Read only/ }).click();
    await dialog.getByRole("button", { name: "Create link" }).click();
    await vi.waitFor(() => expect(state.createPairingCredential).toHaveBeenCalledTimes(1));
    expect(state.createPairingCredential).toHaveBeenCalledWith(
      expect.objectContaining({ input: { scopes: PAIRING_PRESETS["read-only"] } }),
    );
  });
});
