import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { Atom } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

const state = vi.hoisted(() => ({
  instanceId: "codex",
  allowlist: null as ReadonlyArray<string> | null,
  sent: [] as Array<ReadonlyArray<string> | null>,
}));

vi.mock(import("~/state/query"), async (importOriginal) => ({
  ...(await importOriginal()),
  useEnvironmentQuery: (() => ({
    data: {
      servers: [
        { name: "with.dot", sources: [{ driver: "codex" }] },
        { name: "disabled", sources: [{ driver: "codex", disabled: true }] },
        { name: "unrelated", sources: [{ driver: "claudeAgent" }] },
      ],
    },
  })) as never,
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
      agentMcpServers: vi.fn(actual.serverEnvironment.agentMcpServers),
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
import { DraftId, useComposerDraftStore } from "../../composerDraftStore";
import { serverEnvironment } from "../../state/server";
import { ThreadMcpServersPanel } from "./ThreadMcpServersPanel";

const panel = (
  <ThreadMcpServersPanel
    environmentId={EnvironmentId.make("environment")}
    threadId={ThreadId.make("thread")}
    projectId={ProjectId.make("project")}
  />
);

it("selects a configured server before sending without touching a live session", async () => {
  const environmentId = EnvironmentId.make("environment");
  const draftId = DraftId.make("light");
  const threadId = ThreadId.make("light-thread");
  const store = useComposerDraftStore.getState();
  store.setProjectDraftThreadId(
    scopeProjectRef(environmentId, ProjectId.make("project")),
    draftId,
    { threadId },
  );
  state.sent = [];
  await using screen = await render(
    <ThreadMcpServersPanel
      environmentId={environmentId}
      projectId={ProjectId.make("project")}
      threadId={threadId}
      draftId={draftId}
    />,
  );
  await screen.getByRole("button", { name: "Only" }).click();
  expect(store.getDraftSession(draftId)?.mcpServerAllowlist).toEqual([]);
  expect(serverEnvironment.agentMcpServers).toHaveBeenLastCalledWith({
    environmentId,
    input: { projectId: ProjectId.make("project") },
  });
  await expect.element(screen.getByText("disabled")).not.toBeInTheDocument();
  await expect.element(screen.getByText("unrelated")).not.toBeInTheDocument();
  await screen.getByText("with.dot").click();
  await expect.element(screen.getByRole("checkbox", { name: "with.dot" })).toBeChecked();
  expect(store.getDraftSession(draftId)?.mcpServerAllowlist).toEqual(["with.dot"]);
  const names = screen.getByRole("textbox", { name: "MCP server names, separated by commas" });
  await names.fill("");
  await userEvent.keyboard("{Enter}");
  expect(store.getDraftSession(draftId)?.mcpServerAllowlist).toEqual([]);
  await screen.getByText("with.dot").click();
  expect(store.getDraftSession(draftId)?.mcpServerAllowlist).toEqual(["with.dot"]);
  await screen.getByRole("button", { name: "None" }).click();
  expect(store.getDraftSession(draftId)?.mcpServerAllowlist).toEqual([]);
  expect(state.sent).toEqual([]);
});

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
    expect(serverEnvironment.agentMcpServers).toHaveBeenLastCalledWith({
      environmentId: EnvironmentId.make("environment"),
      input: { threadId: ThreadId.make("thread") },
    });
    await screen.getByRole("textbox", { name: "MCP server names, separated by commas" }).click();
    await userEvent.keyboard("notes, tracker,, notes{Enter}");
    expect(state.sent).toEqual([[], ["notes", "tracker"]]);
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
