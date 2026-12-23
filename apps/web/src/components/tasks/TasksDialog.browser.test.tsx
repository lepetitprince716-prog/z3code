import "~/index.css";

import { RegistryContext } from "@effect/atom-react";
import { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { AsyncResult, Atom } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { act, render } from "../../../test/render";

const state = vi.hoisted(() => ({
  phase: "connected",
  answers: new Map<boolean, unknown>(),
  retryNow: vi.fn(),
}));

vi.mock(import("../../state/environments"), async (original) => ({
  ...(await original()),
  useEnvironment: () =>
    ({
      environmentId: "studio",
      label: "Studio",
      connection: { phase: state.phase, error: null, traceId: null },
      entry: { enabled: true, target: {} },
    }) as never,
}));
vi.mock(import("../../state/entities"), async (original) => ({
  ...(await original()),
  useProjects: () => [{ id: "storefront", environmentId: "studio", title: "storefront" }] as never,
}));
vi.mock(import("../../state/server"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      tasksBoard: ({ input }: { input: { refresh?: boolean } }) =>
        state.answers.get(input.refresh ?? false),
      tasksAssignments: () => Atom.make(AsyncResult.initial()),
      providersValueAtom: () => Atom.make([]),
    } as never,
  };
});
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
import { openTasksDialog, TasksDialogHost } from "./TasksDialog";

const answer = (result: unknown) => Atom.make(result).pipe(Atom.keepAlive);
const board = AsyncResult.success({
  enabled: true,
  board: {
    waiting: [
      { id: "task-1", title: "Choose a database", status: "blocked", priority: 2, labels: [] },
    ],
    staleWaiting: [],
    ready: [],
  },
});
const failure = AsyncResult.fail(new Error("bd did not answer"));

async function open() {
  const screen = await render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <TasksDialogHost />
    </RegistryContext.Provider>,
  );
  await act(() =>
    openTasksDialog({
      environmentId: EnvironmentId.make("studio"),
      projectId: ProjectId.make("storefront"),
    }),
  );
  return screen;
}

it("keeps the list when it could not be refreshed, and says so", async () => {
  state.phase = "connected";
  state.answers = new Map([
    [false, answer(board)],
    [true, answer(failure)],
  ]);
  await using _screen = await open();
  await expect.element(page.getByRole("dialog", { name: "Tasks in storefront" })).toBeVisible();
  await expect.element(page.getByText("Choose a database")).toBeVisible();

  const refresh = page.getByRole("button", { name: "Refresh tasks" });
  await userEvent.click(refresh);
  await expect
    .element(page.getByRole("alert"))
    .toMatchTextContent(/Couldn't refresh the list, so it may be out of date./);
  await expect.element(page.getByText("Choose a database")).toBeVisible();
  await expect.element(refresh).toHaveFocus();
  await userEvent.keyboard("{Escape}");
});

it("offers to reconnect a workstation that is away", async () => {
  state.phase = "available";
  state.answers = new Map([[false, answer(failure)]]);
  await using _screen = await open();
  await expect.element(page.getByText("Studio is not connected")).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Reconnect" }));
  expect(state.retryNow).toHaveBeenCalledWith("studio");
  await userEvent.keyboard("{Escape}");
});
