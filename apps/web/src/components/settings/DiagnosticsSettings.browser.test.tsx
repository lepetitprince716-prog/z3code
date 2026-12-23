import "~/index.css";

import { RegistryContext } from "@effect/atom-react";
import { EnvironmentId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import { Atom } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";

const state = vi.hoisted(() => ({
  scope: null as unknown,
  traces: null as unknown,
  retryNow: vi.fn(),
}));

vi.mock(import("./SettingsScopeContext"), async (original) => ({
  ...(await original()),
  useSettingsScope: () => state.scope as never,
}));
vi.mock(import("../../state/entities"), async (original) => ({
  ...(await original()),
  useQuietThreadShells: () => [],
}));
vi.mock(import("../../state/session"), async (original) => ({
  ...(await original()),
  environmentSession: { sessionStateAtom: () => "session" } as never,
  useEnvironmentScope: () => true,
}));
vi.mock(import("../../state/server"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      liveHostResources: () => "host",
      processDiagnostics: () => "processes",
      traceDiagnostics: () => "traces",
      providersValueAtom: () => Atom.make([]),
    } as never,
  };
});
vi.mock(import("../../state/query"), async (original) => ({
  ...(await original()),
  useEnvironmentQuery: ((atom: string) => ({
    data: null,
    error: null,
    isPending: false,
    refresh: () => {},
    ...(atom === "session"
      ? { data: { authenticated: true, scopes: ["orchestration:read"] } }
      : {}),
    ...(atom === "traces" ? (state.traces as object) : {}),
  })) as never,
}));
vi.mock(import("../../connection/catalog"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    environmentCatalog: { ...actual.environmentCatalog, retryNow: "retryNow" as never },
  };
});
vi.mock(import("../../state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: ((command: unknown) =>
    command === "retryNow" ? state.retryNow : vi.fn()) as never,
}));

import { appAtomRegistry } from "../../rpc/atomRegistry";
import { DiagnosticsSettingsPanel } from "./DiagnosticsSettings";

const studio = (phase: string) => ({
  environmentId: EnvironmentId.make("studio"),
  label: "Studio",
  connection: { phase, error: null, traceId: null },
  entry: { enabled: true, target: {} },
  serverConfig: null,
});

const mount = () =>
  render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <DiagnosticsSettingsPanel />
    </RegistryContext.Provider>,
  );

it("does not call the last hour clean when the log could not be read", async () => {
  state.scope = { environment: studio("connected"), environments: [studio("connected")] };
  state.traces = { error: "boom" };
  await using screen = await mount();
  await expect
    .element(screen.getByRole("heading", { name: "The log could not be read" }))
    .toBeVisible();
  await expect
    .element(screen.getByText("Nothing failed in the last hour."))
    .not.toBeInTheDocument();
  await screen.unmount();

  const readAt = DateTime.makeUnsafe(0);
  state.traces = {
    data: { readAt, error: Option.none(), commonFailures: [], latestFailures: [] },
  };
  await using healthy = await mount();
  await expect.element(healthy.getByText("Nothing failed in the last hour.")).toBeVisible();
});

it("says that the workstation is away and offers to reconnect", async () => {
  state.scope = { environment: null, environments: [studio("available")] };
  await using screen = await mount();
  await expect
    .element(screen.getByRole("heading", { name: "Studio is not connected" }))
    .toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Reconnect" }));
  expect(state.retryNow).toHaveBeenCalledWith("studio");
});
