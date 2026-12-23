import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../test/render";
import { openCommandPalette } from "../commandPaletteBus";
import { useCommandPaletteStore } from "../commandPaletteStore";
import { LAST_USED_PROJECT_STORAGE_KEY } from "../hooks/useHandleNewThread";
import { removeLocalStorageItem } from "../hooks/useLocalStorage";
import { makeThreadFixture } from "../test-fixtures";
import type { Project, Thread } from "../types";
import { CommandPalette } from "./CommandPalette";

const entities = vi.hoisted(() => ({
  projects: [] as ReadonlyArray<Project>,
  threads: [] as ReadonlyArray<Thread>,
  activeThread: undefined as Thread | undefined,
  messageMatches: [] as ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly threadId: ThreadId;
    readonly source: "user";
    readonly snippet: string;
  }>,
  handleNewThread: vi.fn(async () => undefined),
}));
vi.mock("../state/server", async (original) => {
  const actual = await original<typeof import("../state/server")>();
  const { Atom } = await import("effect/reactivity");
  const { compileResolvedKeybindingsConfig } = await import("@t3tools/shared/keybindings");
  const { THREAD_JUMP_KEYBINDING_COMMANDS } = await import("@t3tools/contracts");
  // The default jump bindings are desktop-only; these hold in the browser too.
  const jumpBindings = compileResolvedKeybindingsConfig(
    THREAD_JUMP_KEYBINDING_COMMANDS.map((command, index) => ({
      key: `mod+${index + 1}`,
      command,
    })),
  );
  return { ...actual, primaryServerKeybindingsAtom: Atom.make(jumpBindings) };
});
vi.mock("../hooks/useHandleNewThread", async (original) => {
  const actual = await original<typeof import("../hooks/useHandleNewThread")>();
  return {
    ...actual,
    useHandleNewThread: () => ({
      ...actual.useHandleNewThread(),
      activeThread: entities.activeThread,
      handleNewThread: entities.handleNewThread,
    }),
  };
});
vi.mock("../state/entities", async (original) => ({
  ...(await original<typeof import("../state/entities")>()),
  useProjects: () => entities.projects,
  useVisibleThreadShells: () => entities.threads,
}));

vi.mock("../state/queries", async (original) => ({
  ...(await original<typeof import("../state/queries")>()),
  useThreadSearch: (_environmentIds: unknown, query: string) => ({
    matches: entities.messageMatches,
    query,
    isPending: false,
    isSettled: true,
    failed: false,
  }),
}));

function setup(state: Partial<typeof entities> = {}) {
  // Earlier browser test files share this origin's localStorage; a remembered project
  // that is not listed here hides the default "New thread in <project>" row.
  removeLocalStorageItem(LAST_USED_PROJECT_STORAGE_KEY);
  useCommandPaletteStore.setState(useCommandPaletteStore.getInitialState(), true);
  entities.projects = state.projects ?? [];
  entities.threads = state.threads ?? [];
  entities.activeThread = state.activeThread;
  entities.messageMatches = state.messageMatches ?? [];
  entities.handleNewThread.mockClear();
}

function makeProject(title: string): Project {
  return {
    id: ProjectId.make(title),
    environmentId: EnvironmentId.make("local"),
    title,
    workspaceRoot: `/work/${title}`,
    repositoryIdentity: null,
    defaultModelSelection: null,
    createdAt: "2026-03-01T00:00:00.000Z",
    updatedAt: "2026-03-01T00:00:00.000Z",
    scripts: [],
  };
}

describe("CommandPalette open intents", () => {
  it("opens a searched project's latest listed thread, not a newer subagent, delegated task, or parked thread", async () => {
    const environmentId = EnvironmentId.make("local");
    const projectId = ProjectId.make("acme");
    const parentId = ThreadId.make("parent");
    const delegatedId = ThreadId.make("delegated");
    setup({
      projects: [
        {
          id: projectId,
          environmentId,
          title: "Acme",
          workspaceRoot: "/work/acme",
          repositoryIdentity: null,
          defaultModelSelection: null,
          createdAt: "2026-03-01T00:00:00.000Z",
          updatedAt: "2026-03-01T00:00:00.000Z",
          scripts: [],
        },
      ],
      threads: [
        makeThreadFixture({
          id: parentId,
          environmentId,
          projectId,
          latestUserMessageAt: "2026-03-02T00:00:00.000Z",
        }),
        makeThreadFixture({
          id: ThreadId.make("subagent"),
          environmentId,
          projectId,
          updatedAt: "2026-03-03T00:00:00.000Z",
          lineage: {
            rootThreadId: parentId,
            parentThreadId: parentId,
            relationshipToParent: "subagent",
          },
        }),
        makeThreadFixture({
          id: delegatedId,
          environmentId,
          projectId,
          latestUserMessageAt: "2026-03-04T00:00:00.000Z",
          delegatedFrom: {
            environmentId,
            threadId: parentId,
            title: "Parent",
          },
        }),
        makeThreadFixture({
          id: ThreadId.make("settled"),
          environmentId,
          projectId,
          latestUserMessageAt: "2026-03-05T00:00:00.000Z",
          settledOverride: "settled",
        }),
        makeThreadFixture({
          id: ThreadId.make("snoozed"),
          environmentId,
          projectId,
          latestUserMessageAt: "2026-03-06T00:00:00.000Z",
          snoozedUntil: "2999-01-01T00:00:00.000Z",
        }),
      ],
    });
    await using screen = await render(<CommandPalette>{null}</CommandPalette>);

    openCommandPalette({ query: "Acme" });
    await page.getByRole("option", { name: /Acme/ }).first().click();

    await vi.waitFor(() => expect(screen.router?.state.location.pathname).toBe("/local/parent"));
  });

  it("numbers filtered New thread in… rows from 1 and jumps to them", async () => {
    using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("Linux x86_64");
    setup({ projects: [makeProject("server"), makeProject("lima")] });
    await using _screen = await render(<CommandPalette>{null}</CommandPalette>);

    openCommandPalette({ open: "new-thread-in" });
    await userEvent.fill(page.getByPlaceholder("Search…"), "li");
    await expect.element(page.getByRole("option", { name: /server/ })).not.toBeInTheDocument();
    await expect.element(page.getByRole("option", { name: /lima/ })).toMatchTextContent("Ctrl+1");
    await userEvent.keyboard("{Control>}1{/Control}");

    await vi.waitFor(() =>
      expect(entities.handleNewThread).toHaveBeenCalledWith({
        environmentId: EnvironmentId.make("local"),
        projectId: ProjectId.make("lima"),
      }),
    );
  });

  it("takes what is typed on a touch screen, and raises no keyboard over a list", async () => {
    setup({ projects: [makeProject("server")] });
    const realMatchMedia = window.matchMedia.bind(window);
    using _touch = vi
      .spyOn(window, "matchMedia")
      .mockImplementation((query) => realMatchMedia(query === "(pointer: coarse)" ? "all" : query));
    await using _screen = await render(<CommandPalette>{null}</CommandPalette>);
    const field = page.getByRole("combobox");

    openCommandPalette({ query: "" });
    await expect.element(field).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await expect.element(field).not.toBeInTheDocument();

    openCommandPalette({ open: "new-thread-in" });
    await expect.element(page.getByRole("dialog")).toHaveFocus();
  });

  it("marks the row Enter runs, and the first Down leaves it", async () => {
    setup({ projects: [makeProject("server"), makeProject("lima")] });
    await using _screen = await render(<CommandPalette>{null}</CommandPalette>);

    openCommandPalette({ open: "new-thread-in" });
    const rows = page.getByRole("option");
    await expect.element(rows.nth(0)).toHaveAttribute("data-active", "true");
    await userEvent.keyboard("{ArrowDown}");
    await expect.element(rows.nth(1)).toHaveAttribute("data-active", "true");
    await expect.element(rows.nth(0)).not.toHaveAttribute("data-active");

    await userEvent.keyboard("serv");
    await expect.element(page.getByRole("option", { name: /lima/ })).not.toBeInTheDocument();
    await expect.element(rows.nth(0)).toHaveAttribute("data-active", "true");
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() =>
      expect(entities.handleNewThread).toHaveBeenCalledWith({
        environmentId: EnvironmentId.make("local"),
        projectId: ProjectId.make("server"),
      }),
    );
  });

  it("starts another thread without a project from one", async () => {
    const scratch: Project = { ...makeProject("No project"), isScratch: true };
    const open = makeThreadFixture({
      id: ThreadId.make("open"),
      environmentId: scratch.environmentId,
      projectId: scratch.id,
      title: "Open now",
    });
    setup({ projects: [scratch, makeProject("server")], activeThread: open, threads: [open] });
    await using _screen = await render(<CommandPalette>{null}</CommandPalette>);

    openCommandPalette();
    await expect.element(page.getByRole("option", { name: "New thread in…" })).toBeVisible();
    await expect
      .element(page.getByRole("option", { name: "New thread in No project" }))
      .not.toBeInTheDocument();
  });

  it("offers no agent restart to a connection that may not run agents", async () => {
    const project = makeProject("server");
    const open = makeThreadFixture({
      id: ThreadId.make("open"),
      environmentId: project.environmentId,
      projectId: project.id,
    });
    // The connection of these tests holds no permissions.
    setup({ projects: [project], activeThread: open, threads: [open] });
    await using _screen = await render(<CommandPalette>{null}</CommandPalette>);

    openCommandPalette({ query: "agent" });
    await expect.element(page.getByRole("option").first()).toBeVisible();
    await expect
      .element(page.getByRole("option", { name: "Restart agent" }))
      .not.toBeInTheDocument();
  });

  it("says what a recent thread waits for and leaves the open one out", async () => {
    const environmentId = EnvironmentId.make("local");
    const open = makeThreadFixture({ id: ThreadId.make("open"), environmentId, title: "Open now" });
    setup({
      projects: [makeProject("server")],
      activeThread: open,
      threads: [
        open,
        makeThreadFixture({
          id: ThreadId.make("waiting"),
          environmentId,
          projectId: ProjectId.make("server"),
          title: "Archive old orders",
          hasPendingApprovals: true,
        }),
      ],
    });
    await using _screen = await render(<CommandPalette>{null}</CommandPalette>);

    openCommandPalette();
    const waiting = page.getByRole("option", { name: /Archive old orders/ });
    await expect.element(waiting).toMatchTextContent(/server.*Needs approval/);
    await expect.element(page.getByRole("option", { name: /^Open now/ })).not.toBeInTheDocument();
    // Nothing the open thread has no use for.
    await expect
      .element(page.getByRole("option", { name: "Show subagents" }))
      .not.toBeInTheDocument();
  });

  it("names the project of a thread found by a message, in the reader's words", async () => {
    const scratch: Project = { ...makeProject("scratch"), isScratch: true };
    const thread = (id: string, projectId: ProjectId) =>
      makeThreadFixture({
        id: ThreadId.make(id),
        environmentId: scratch.environmentId,
        projectId,
        title: "Nightly job",
      });
    const server = makeProject("server");
    const threads = [thread("one", server.id), thread("two", scratch.id)];
    setup({
      projects: [server, scratch],
      threads,
      messageMatches: threads.map(({ environmentId, id }) => ({
        environmentId,
        threadId: id,
        source: "user",
        snippet: "it runs out of memory",
      })),
    });
    await using _screen = await render(<CommandPalette>{null}</CommandPalette>);

    openCommandPalette({ query: "out of memory" });
    const rows = page.getByRole("option", { name: /Nightly job/ });
    await expect.element(rows).toHaveLength(2);
    await expect.element(rows.nth(0)).toMatchTextContent(/out of memory.*server/);
    await expect.element(rows.nth(1)).toMatchTextContent(/out of memory.*No project/);
  });

  it("shows the environment label on scratch threads without a project", async () => {
    const environmentId = EnvironmentId.make("remote");
    setup({
      projects: [],
      threads: [
        makeThreadFixture({
          id: ThreadId.make("scratch-thread"),
          environmentId,
          projectId: ProjectId.make("missing-scratch-project"),
          title: "Scratchpad investigation",
          branch: null,
        }),
      ],
    });
    await using _screen = await render(<CommandPalette>{null}</CommandPalette>);

    openCommandPalette({ query: "Scratchpad" });

    const option = page.getByRole("option", { name: /Scratchpad investigation/ });
    await expect.element(option).toBeVisible();
    await expect.element(option.getByText("Remote")).toBeVisible();
  });
});
