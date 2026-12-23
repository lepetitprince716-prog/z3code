import { EnvironmentId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import { AppAtomRegistryProvider } from "../../rpc/atomRegistry";

const deskId = EnvironmentId.make("desk");
const state = vi.hoisted(() => ({ connected: true, allowed: true }));
const issuedAt = DateTime.makeUnsafe("2026-12-01T09:00:00.000Z");

function desk() {
  return {
    environmentId: deskId,
    label: "Desk",
    displayUrl: "http://desk:3737",
    pinned: false,
    entry: {
      target: { _tag: "PrimaryConnectionTarget", httpBaseUrl: "http://desk:3737" },
      profile: Option.none(),
      enabled: true,
    },
    connection: { phase: state.connected ? "connected" : "offline", error: null, traceId: null },
    refusedRouteIds: [],
    serverConfig: null,
  };
}

vi.mock(import("~/state/environments"), async (original) => ({
  ...(await original()),
  useEnvironments: (() => ({ environments: [desk()] })) as never,
  useEnvironment: ((id: string | null) => (id === deskId ? desk() : null)) as never,
  usePrimaryEnvironment: (() => desk()) as never,
  usePrimaryEnvironmentId: (() => deskId) as never,
}));
vi.mock(import("~/state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentScope: () => state.allowed,
  useEnvironmentScopeDenied: () => !state.allowed,
  readEnvironmentScope: () => true,
  useEnvironmentSessionState: (() => ({ data: null })) as never,
}));
vi.mock(import("~/state/query"), async (original) => ({
  ...(await original()),
  // The last snapshot stays readable after the connection is lost.
  useEnvironmentQuery: (() => ({
    data: {
      type: "snapshot",
      payload: {
        pairingLinks: [],
        clientSessions: [
          {
            sessionId: "phone",
            subject: "phone",
            scopes: [],
            client: { label: "Phone", deviceType: "mobile" },
            issuedAt,
            expiresAt: issuedAt,
            lastConnectedAt: issuedAt,
            connected: true,
            current: false,
          },
        ],
      },
    },
    error: null,
    isPending: false,
    refresh: () => {},
  })) as never,
}));
vi.mock(import("@tanstack/react-router"), async (original) => ({
  ...(await original()),
  useSearch: (() => null) as never,
  useNavigate: (() => vi.fn()) as never,
  useLocation: (() => "") as never,
}));

import { ConnectionsSettings } from "./ConnectionsSettings";

describe("ConnectionsSettings", () => {
  it.each([true, false])("lists who has access only while connected (%s)", async (connected) => {
    state.connected = connected;
    state.allowed = true;
    await using _screen = await render(
      <AppAtomRegistryProvider>
        <ConnectionsSettings view="access" />
      </AppAtomRegistryProvider>,
    );
    await expect.element(page.getByText("Authorized devices")).toBeVisible();
    expect(page.getByText("Phone", { exact: true }).query() !== null).toBe(connected);
    expect(page.getByRole("button", { name: "Revoke others" }).query() !== null).toBe(connected);
    expect(page.getByText("Desk is not connected").query() !== null).toBe(!connected);
    expect(page.getByRole("button", { name: "Reconnect" }).query() !== null).toBe(!connected);
  });

  it("says why there is no device list for a connection that may not see it", async () => {
    state.connected = true;
    state.allowed = false;
    await using _screen = await render(
      <AppAtomRegistryProvider>
        <ConnectionsSettings view="access" />
      </AppAtomRegistryProvider>,
    );
    await expect.element(page.getByText("Authorized devices")).toBeVisible();
    await expect
      .element(page.getByText("This connection cannot see or manage devices."))
      .toBeVisible();
    expect(page.getByText("Phone", { exact: true }).query()).toBeNull();
  });
});
