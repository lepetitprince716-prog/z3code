import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { Atom } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

const state = vi.hoisted(() => ({
  instanceId: "codex",
  allowlist: null as ReadonlyArray<string> | null,
  sent: [] as Array<ReadonlyArray<string> | null>,
}));

vi.mock(import("~/state/threads"), async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    environmentThreadShells: {
      ...actual.environmentThreadShells,
      threadShellAtom: (() =>
        Atom.make({
          source: { providerInstanceId: state.instanceId, mcpServerAllowlist: state.allowlist },
        })) as never,
    },
  };
});
vi.mock(import("~/state/server"), async (importOriginal) => {
  const actual = await importOriginal();
  const providers = Atom.make([
    { instanceId: "codex", driver: "codex" },
    { instanceId: "claude", driver: "claudeAgent" },
  ]);
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      providersValueAtom: (() => providers) as never,
    },
  };
});
vi.mock(import("~/state/use-orchestration-command"), async (importOriginal) => ({
  ...(await importOriginal()),
  useOrchestrationCommand: (() =>
    async ({ input }: { input: { mcpServerAllowlist: ReadonlyArray<string> | null } }) => {
      state.sent.push(input.mcpServerAllowlist);
      return { _tag: "Success" };
    }) as never,
}));

import { render } from "../../../test/render";
import { ThreadMcpServersPanel } from "./ThreadMcpServersPanel";

const panel = (
  <ThreadMcpServersPanel
    environmentId={EnvironmentId.make("environment")}
    threadId={ThreadId.make("thread")}
  />
);

it("offers no MCP server choice for a provider that cannot filter them", async () => {
  state.instanceId = "claude";
  state.allowlist = null;
  await using screen = await render(panel);
  await expect.element(screen.getByText("MCP servers")).not.toBeInTheDocument();
});

it("sends the typed names, none, or every server again", async () => {
  state.instanceId = "codex";
  state.allowlist = null;
  state.sent = [];
  {
    await using screen = await render(panel);
    await screen.getByRole("button", { name: "Only" }).click();
    await screen.getByRole("textbox", { name: "MCP server names, separated by commas" }).click();
    await userEvent.keyboard("notes, tracker,, notes{Enter}");
    expect(state.sent).toEqual([["notes", "tracker"]]);
  }

  state.allowlist = ["notes"];
  state.sent = [];
  await using screen = await render(panel);
  await expect
    .element(screen.getByRole("textbox", { name: "MCP server names, separated by commas" }))
    .toHaveValue("notes");
  await screen.getByRole("button", { name: "None" }).click();
  await screen.getByRole("button", { name: "All" }).click();
  expect(state.sent).toEqual([[], null]);
});
