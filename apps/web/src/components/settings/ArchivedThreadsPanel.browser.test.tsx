import { EnvironmentId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import { ArchivedThreadsPanel } from "./ArchivedThreadsPanel";

const laptopId = EnvironmentId.make("laptop");
const serverId = EnvironmentId.make("server");

const state = vi.hoisted(() => ({
  serverPhase: "disconnected",
  loadedIds: [] as string[],
  isLoading: false,
  refresh: vi.fn(),
}));

const environment = (environmentId: EnvironmentId, label: string, phase: string) => ({
  environmentId,
  label,
  entry: { target: { _tag: "BearerConnectionTarget" } },
  connection: { phase },
  serverConfig: null,
});

vi.mock(import("./SettingsScopeContext"), async (original) => ({
  ...(await original()),
  useSettingsScope: (() => ({
    scope: { kind: "all", label: "All", members: [], environmentIds: [laptopId, serverId] },
    groups: [],
    environments: [
      environment(laptopId, "Laptop", "connected"),
      environment(serverId, "Server", state.serverPhase),
    ],
  })) as never,
}));
vi.mock(import("../../lib/archivedThreadsState"), async (original) => ({
  ...(await original()),
  useArchivedThreadSnapshots: (() => ({
    snapshots: state.loadedIds.map((environmentId) => ({
      environmentId,
      snapshot: { projects: [], threads: [] },
    })),
    error: state.loadedIds.length < 2 ? "Failed to load archived threads." : null,
    isLoading: state.isLoading,
    refresh: state.refresh,
  })) as never,
}));
vi.mock(import("../../hooks/useThreadActions"), async (original) => ({
  ...(await original()),
  useThreadActions: (() => ({})) as never,
}));

it("names the workstation that is offline and still shows what the others answered", async () => {
  Object.assign(state, { serverPhase: "disconnected", loadedIds: [laptopId], isLoading: true });
  await using _screen = await render(<ArchivedThreadsPanel />);

  await expect.element(page.getByText("No archived threads")).toBeVisible();
  await expect.element(page.getByText("Not connected: Server")).toBeVisible();
  await expect.element(page.getByText("Couldn't load archived threads")).not.toBeInTheDocument();
});

it("names the connected workstation whose archive did not load", async () => {
  Object.assign(state, { serverPhase: "connected", loadedIds: [laptopId], isLoading: false });
  await using _screen = await render(<ArchivedThreadsPanel />);

  await expect.element(page.getByText("Couldn't load archived threads: Server")).toBeVisible();
});

it("reports a failure and tries again when no workstation answered", async () => {
  Object.assign(state, { serverPhase: "connected", loadedIds: [], isLoading: false });
  await using _screen = await render(<ArchivedThreadsPanel />);

  await expect.element(page.getByText("Couldn't load archived threads")).toBeVisible();
  await page.getByRole("button", { name: "Try again" }).click();
  expect(state.refresh).toHaveBeenCalledOnce();
});
