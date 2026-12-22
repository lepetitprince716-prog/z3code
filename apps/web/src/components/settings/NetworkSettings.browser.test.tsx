import { type ServerNetworkDiagnosticsResult } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";

import { render } from "../../../test/render";
import { NetworkSettingsPanel } from "./NetworkSettings";

const { data, refresh } = vi.hoisted(() => ({
  data: {
    workstations: [],
    destinations: [],
    bytesSent: 0,
    refusals: { total: 0, recent: [] },
  } as ServerNetworkDiagnosticsResult,
  refresh: vi.fn(),
}));

vi.mock(import("./SettingsScopeContext"), async (original) => ({
  ...(await original()),
  useSettingsScope: (() => ({
    environment: {
      environmentId: "desk",
      serverConfig: {
        settings: { textGenerators: { local: { baseUrl: "http://models.test:8080/v1" } } },
      },
    },
  })) as never,
}));
vi.mock(import("../../state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentScope: () => true,
}));
vi.mock(import("../../state/query"), async (original) => ({
  ...(await original()),
  useEnvironmentQuery: (() => ({ data, isPending: false, error: null, refresh })) as never,
}));

it("distinguishes a local-only server from one that blocked requests and refreshes on demand", async () => {
  await using screen = await render(<NetworkSettingsPanel />);
  await expect.element(screen.getByText("This server can only connect to itself.")).toBeVisible();
  await expect.element(screen.getByText("No connections have been blocked.")).toBeVisible();
  expect(refresh).not.toHaveBeenCalled();
  await screen.getByRole("button", { name: "Refresh" }).click();
  expect(refresh).toHaveBeenCalledTimes(1);
});

it("links every source of a host and shows the total even when only the latest refusal remains", async () => {
  const snapshot: ServerNetworkDiagnosticsResult = {
    workstations: [{ origin: "https://lab.test", name: "Lab" }],
    destinations: [
      {
        host: "receiver.test",
        linked: true,
        settings: ["observability.otlpMetricsUrl", "textGenerators.local.baseUrl"],
      },
    ],
    bytesSent: 512,
    refusals: {
      total: 201,
      recent: [
        {
          time: 1234567890000,
          protocol: "tcp",
          host: "blocked.test",
          port: 443,
          callSite: "example.ts:4",
        },
      ],
    },
  };
  Object.assign(data, snapshot);
  await using screen = await render(<NetworkSettingsPanel />);
  await expect.element(screen.getByText("512 B")).toBeVisible();
  await expect.element(screen.getByText("receiver.test")).toBeVisible();
  await expect.element(screen.getByText("https://lab.test")).toBeVisible();
  await expect
    .element(screen.getByRole("link", { name: "Lab" }))
    .toHaveAttribute("href", "/settings/connections#remote-environments");
  for (const [name, target] of [
    ["Metrics endpoint", "/settings/diagnostics?machine=desk#telemetry-export"],
    ["Text generator: models.test:8080", "/settings/providers?machine=desk#text-generators"],
    ["Linked workstation", "/settings/connections?machine=desk#linked-environments"],
  ] as const) {
    await expect.element(screen.getByRole("link", { name })).toHaveAttribute("href", target);
  }
  await expect.element(screen.getByText("Total: 201")).toBeVisible();
  await expect.element(screen.getByText("TCP blocked.test:443")).toBeVisible();
  await expect.element(screen.getByText("example.ts:4")).toBeVisible();
});
