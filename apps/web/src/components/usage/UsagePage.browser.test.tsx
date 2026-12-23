import "~/index.css";

import { EnvironmentId, ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";

const state = vi.hoisted(() => ({
  isConnected: true,
  hasLaptop: false,
  laptopIsConnected: true,
  asks: false,
  turns: 0,
  retryNow: vi.fn(),
}));

const workstationUsage = (id: string, label: string, isConnected: boolean) => ({
  environmentId: EnvironmentId.make(id),
  label,
  isConnected,
  canReadDiagnostics: isConnected,
  connection: { phase: isConnected ? "connected" : "available", error: null },
  accessRequests: state.asks
    ? [
        {
          instanceId: ProviderInstanceId.make("claudeAgent"),
          driver: ProviderDriverKind.make("claudeAgent"),
        },
      ]
    : [],
  error: isConnected ? null : "This workstation is not connected.",
  summary: null,
});
const everyUsage = () => [
  workstationUsage("studio", "Studio", state.isConnected),
  ...(state.hasLaptop ? [workstationUsage("laptop", "Laptop", state.laptopIsConnected)] : []),
];
vi.mock(import("../../state/usage"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    useUsage: ((window: unknown) => {
      const environments = everyUsage();
      const merged = actual.mergeAnsweredUsage([]);
      return {
        merged,
        environments,
        selectedEnvironments: environments,
        isPending: false,
        shown: { window, merged, environments },
        isPartial: false,
      };
    }) as never,
  };
});
vi.mock(import("../../state/meters"), async (original) => ({
  ...(await original()),
  useTurnMeters: ((window: unknown, environmentIds: readonly string[]) => {
    const meters = { turns: state.turns, reportedTurns: 0, inputTokens: 0, outputTokens: 0 };
    return {
      window,
      read: {
        isPending: false,
        failed: [],
        answers: environmentIds.map((environmentId) => ({
          environmentId,
          meters: {
            days: [],
            breakdown: {
              periods: state.turns
                ? [{ start: "2026-01-01", providerInstanceId: "claudeAgent", meters }]
                : [],
              groups: state.turns
                ? [{ providerInstanceId: "claudeAgent", driver: "claudeAgent", model: "m", meters }]
                : [],
            },
          },
        })),
      },
    };
  }) as never,
}));
vi.mock(import("../../state/environments"), async (original) => ({
  ...(await original()),
  useEnvironments: () =>
    ({
      environments: everyUsage().map((usage) => ({
        ...usage,
        entry: { enabled: true, target: {} },
      })),
    }) as never,
}));
vi.mock(import("./UsageLimits"), async (original) => ({
  ...(await original()),
  UsageLimits: () => null,
}));
vi.mock(import("./UsageWorkstations"), async (original) => ({
  ...(await original()),
  UsageWorkstations: () => null,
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

import { UsagePage } from "./UsagePage";

const setup = (patch: Partial<typeof state>) => {
  localStorage.removeItem("t3code:usage-page-preferences:v1");
  Object.assign(
    state,
    { isConnected: true, hasLaptop: false, laptopIsConnected: true, asks: false, turns: 0 },
    patch,
  );
};

it("asks for agents' records also when z3code itself ran no turns", async () => {
  setup({ asks: true });
  await using _screen = await render(<UsagePage />);
  await expect.element(page.getByText("Show agent usage?")).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Allow", exact: true })).toBeVisible();
});

it("keeps the figures when the workstation goes away, and offers to reconnect", async () => {
  setup({ turns: 12 });
  await using screen = await render(<UsagePage />);
  await expect.element(page.getByRole("button", { name: /^Turns/ })).toMatchTextContent(/12/);

  state.isConnected = false;
  await screen.rerender(<UsagePage />);
  await expect
    .element(page.getByRole("status").filter({ hasText: "Studio is not connected" }))
    .toBeVisible();
  await expect.element(page.getByRole("button", { name: /^Turns/ })).toMatchTextContent(/12/);
  await userEvent.click(page.getByRole("button", { name: "Reconnect" }));
  expect(state.retryNow).toHaveBeenCalledWith("studio");
});

it("says for each workstation whether its use is included once both are away", async () => {
  setup({ turns: 12, hasLaptop: true, laptopIsConnected: false });
  await using screen = await render(<UsagePage />);
  const laptop = page.getByText("Laptop is not connected, so its use is missing here.");
  await expect.element(laptop).toBeVisible();

  state.isConnected = false;
  await screen.rerender(<UsagePage />);
  await expect
    .element(page.getByText("Studio is not connected. Its use from before is included here."))
    .toBeVisible();
  await expect.element(laptop).toBeVisible();
});

it("says that the workstation is away when it never reported", async () => {
  setup({ isConnected: false });
  await using _screen = await render(<UsagePage />);
  await expect.element(page.getByText("Studio is not connected", { exact: true })).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Reconnect" })).toBeVisible();
});
