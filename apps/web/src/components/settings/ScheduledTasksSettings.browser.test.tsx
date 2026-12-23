import { RegistryContext } from "@effect/atom-react";
import * as Effect from "effect/Effect";
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity";
import {
  DEFAULT_UNIFIED_SETTINGS,
  EnvironmentId,
  ProjectId,
  ProviderInstanceId,
  ProviderDriverKind,
  type ServerProvider,
  type UnifiedSettings,
  ScheduledTaskId,
  ThreadId,
  type ScheduledTask,
} from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { scheduleTimeZoneLabel } from "@t3tools/client-runtime/scheduled-task-time-zone";
import { createModelCapabilities } from "@t3tools/shared/model";
import { act, render } from "../../../test/render";
import { ScheduledTasksSettings } from "./ScheduledTasksSettings";
import { startWorkspaceFocus } from "../../lib/workspaceFocus";
import { ConfirmDialogHost } from "../ConfirmDialogHost";
import { toastManager } from "../ui/toast";

const environmentId = EnvironmentId.make("laptop");
const projectId = ProjectId.make("project");
const task: ScheduledTask = {
  id: ScheduledTaskId.make("nightly"),
  title: "Review issues",
  prompt: "Review open issues",
  enabled: true,
  schedule: { type: "interval", everyMs: 60_000 },
  projectId,
  threadId: ThreadId.make("older-thread"),
  workspaceStrategy: { type: "root" },
  modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5.4" },
  runtimeMode: "full-access",
  interactionMode: "default",
  createdBy: "user",
  creationSource: "web",
  createdAt: "2026-09-17T00:00:00.000Z",
  updatedAt: "2026-09-17T00:00:00.000Z",
  nextRunAt: null,
  lastRunAt: null,
  lastRunStatus: "never",
  lastRunError: null,
  runCount: 0,
};

// Stands in for the thread family read the editor makes when the shell lacks the bound thread.
const threadFamilyRead = {
  snapshotSequence: 1,
  threads: [
    {
      id: task.threadId,
      title: "Fix login bug",
      modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5.5" },
    },
  ],
};

const state = vi.hoisted(() => ({
  connected: true,
  tasksLoaded: true,
  remove: vi.fn(),
  run: vi.fn(),
  tasks: [] as ScheduledTask[],
  secondary: false,
  secondaryLabel: "Secondary",
  readOnly: false,
  providers: null as unknown as Atom.Writable<ReadonlyArray<ServerProvider>>,
  settings: null as unknown as UnifiedSettings,
  upsert: vi.fn(),
}));
const secondaryId = EnvironmentId.make("secondary");
const permissions = new Map<string, Atom.Writable<boolean>>();
type TaskList = { readonly tasks: ReadonlyArray<ScheduledTask>; readonly timeZone: string };
// The list each machine streams when several are in scope; unset machines are still loading.
const taskLists = new Map<string, Atom.Writable<AsyncResult.AsyncResult<TaskList>>>();
function taskList(id: string) {
  const existing = taskLists.get(id);
  if (existing) return existing;
  const created = Atom.make<AsyncResult.AsyncResult<TaskList>>(AsyncResult.initial());
  taskLists.set(id, created);
  return created;
}

function setup() {
  state.connected = true;
  state.tasksLoaded = true;
  state.remove.mockReset().mockReturnValue(Effect.succeed({ id: task.id }));
  state.run.mockReset();
  state.tasks = [task];
  state.secondary = false;
  state.secondaryLabel = "Secondary";
  state.readOnly = false;
  state.providers = Atom.make<ReadonlyArray<ServerProvider>>([]);
  state.settings = DEFAULT_UNIFIED_SETTINGS;
  state.upsert.mockReset().mockReturnValue(Effect.succeed({ task }));
  permissions.clear();
  taskLists.clear();
  permissions.set(environmentId, Atom.make(true));
  permissions.set(secondaryId, Atom.make(true));
  permissions.set("", Atom.make(false));
}

function secondaryEnvironment() {
  return { ...environment(), environmentId: secondaryId, label: state.secondaryLabel };
}

vi.mock(import("../../state/session"), async (original) => ({
  ...(await original()),
  readEnvironmentScope: () => true,
  useEnvironmentScopeDenied: () => state.readOnly,
}));

function environment() {
  return {
    environmentId,
    label: "Laptop",
    entry: { target: { _tag: "PrimaryConnectionTarget" } },
    connection: { phase: state.connected ? "connected" : "disconnected" },
    serverConfig: state.connected
      ? { environment: { platform: "linux", capabilities: { oneTimeSchedules: true } } }
      : null,
  };
}

vi.mock(import("./SettingsScopeContext"), async (original) => {
  const scope = () => {
    const entry = environment();
    return {
      scope: { kind: "all", label: "All", members: [], environmentIds: [environmentId] },
      environments: state.secondary ? [entry, secondaryEnvironment()] : [entry],
      connectedEnvironments: state.connected
        ? state.secondary
          ? [entry, secondaryEnvironment()]
          : [entry]
        : [],
      environment: entry,
      target: null,
      targets: [],
    };
  };
  return {
    ...(await original()),
    useSettingsScope: scope as never,
  };
});
vi.mock(import("../../state/server"), async (original) => {
  const actual = await original();

  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      deleteScheduledTask: {
        ...actual.serverEnvironment.deleteScheduledTask,
        run: state.remove,
      },
      runScheduledTaskNow: { ...actual.serverEnvironment.runScheduledTaskNow, run: state.run },
      providersValueAtom: (() => state.providers) as never,
      scheduledTasksLive: (({ environmentId }: { environmentId: string }) =>
        taskList(environmentId)) as never,
      upsertScheduledTask: {
        ...actual.serverEnvironment.upsertScheduledTask,
        run: state.upsert,
        permissionAtom: (id: string | null) => permissions.get(id ?? "")!,
      },
    },
  };
});
vi.mock(import("../../state/threads"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    threadFamilies: { ...actual.threadFamilies, familyAtom: (() => threadFamilyRead) as never },
  };
});
// Mirrors the real query: a null request (disconnected environment) has no data.
vi.mock(import("../../state/query"), async (original) => ({
  ...(await original()),
  useEnvironmentQuery: ((request: unknown) => ({
    data:
      request === null || request === threadFamilyRead
        ? request
        : { tasks: state.tasksLoaded ? state.tasks : [] },
    error: null,
    isPending: false,
    refresh: vi.fn(),
  })) as never,
}));
vi.mock(import("../../state/environments"), async (original) => ({
  ...(await original()),
  useEnvironmentHttpBaseUrl: () => "http://laptop.example:3737",
  useEnvironment: ((id: EnvironmentId) =>
    id === secondaryId ? secondaryEnvironment() : environment()) as never,
}));
vi.mock(import("../../state/entities"), async (original) => ({
  ...(await original()),
  useProjects: (() => [{ id: projectId, environmentId, title: "Project" }]) as never,
}));
vi.mock(import("../../hooks/useSettings"), async (original) => ({
  ...(await original()),
  useEnvironmentSettings: (() => state.settings) as never,
}));

function setupEffortTask() {
  setup();
  const selection = {
    ...task.modelSelection,
    options: [{ id: "reasoningEffort", value: "high" }],
  };
  state.tasks = [{ ...task, threadId: null, modelSelection: selection }];
  state.settings = { ...DEFAULT_UNIFIED_SETTINGS, defaultModelSelection: selection };
  state.providers = Atom.make<ReadonlyArray<ServerProvider>>([
    {
      instanceId: selection.instanceId,
      driver: ProviderDriverKind.make("codex"),
      enabled: true,
      installed: true,
      version: null,
      status: "ready",
      auth: { status: "authenticated" },
      checkedAt: "2026-11-03T00:00:00.000Z",
      models: [
        {
          slug: selection.model,
          name: "GPT-5.4",
          isCustom: false,
          capabilities: createModelCapabilities({
            optionDescriptors: [
              {
                id: "reasoningEffort",
                label: "Reasoning effort",
                type: "select",
                options: [
                  { id: "low", label: "Low", isDefault: true },
                  { id: "high", label: "High" },
                ],
                currentValue: "low",
              },
            ],
          }),
        },
        { slug: "plain", name: "Plain model", isCustom: false, capabilities: null },
        { slug: "gpt-5.5", name: "Bound model", isCustom: false, capabilities: null },
      ],
      skills: [],
      slashCommands: [],
    },
  ]);
  return selection;
}

async function fillTitleAndPrompt() {
  await userEvent.fill(page.getByRole("textbox", { name: "Name" }), "Effort task");
  await userEvent.fill(page.getByRole("textbox", { name: "Prompt", exact: true }), "Review issues");
}

describe("ScheduledTasksSettings", () => {
  it("only deletes a scheduled task after confirmation, including after cancelling", async () => {
    setup();
    await using screen = await render(
      <>
        <ScheduledTasksSettings />
        <ConfirmDialogHost />
      </>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Actions for Review issues" }));
    await userEvent.click(page.getByRole("menuitem", { name: "Delete", exact: true }));
    await expect.element(page.getByRole("alertdialog")).toBeVisible();
    expect(state.remove).not.toHaveBeenCalled();
    await userEvent.click(page.getByRole("button", { name: "Cancel", exact: true }));
    expect(state.remove).not.toHaveBeenCalled();
    await expect
      .element(screen.getByRole("button", { name: "Actions for Review issues" }))
      .toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Actions for Review issues" }));
    await userEvent.click(page.getByRole("menuitem", { name: "Delete", exact: true }));
    await userEvent.click(page.getByRole("button", { name: "Delete", exact: true }));
    await vi.waitFor(() =>
      expect(state.remove).toHaveBeenCalledExactlyOnceWith(expect.anything(), {
        environmentId,
        input: { id: task.id },
      }),
    );
  });

  it("moves focus to the next task after a delete, then to New task", async () => {
    setup();
    const weekly = { ...task, id: ScheduledTaskId.make("weekly"), title: "Weekly report" };
    state.tasks = [task, weekly];
    const stopFocus = startWorkspaceFocus();
    using _focus = { [Symbol.dispose]: stopFocus };
    const screenOf = () => (
      <div data-workspace-area="settings">
        <ScheduledTasksSettings />
        <ConfirmDialogHost />
      </div>
    );
    await using screen = await render(screenOf());
    const remove = async (title: string, left: ScheduledTask[]) => {
      state.remove.mockImplementationOnce(() => {
        state.tasks = left;
        return Effect.succeed({ id: task.id });
      });
      await userEvent.click(screen.getByRole("button", { name: `Actions for ${title}` }));
      await userEvent.click(page.getByRole("menuitem", { name: "Delete", exact: true }));
      await userEvent.click(page.getByRole("button", { name: "Delete", exact: true }));
    };
    await remove("Review issues", [weekly]);
    await expect.element(screen.getByRole("button", { name: "Weekly report" })).toHaveFocus();
    await screen.rerender(screenOf());
    await remove("Weekly report", []);
    await expect.element(screen.getByRole("button", { name: "New task" })).toHaveFocus();
  });

  it("says that a run started and leads to its thread, then when it last ran", async () => {
    setup();
    vi.setSystemTime("2026-09-17T08:00:45.000Z");
    const addToast = vi.spyOn(toastManager, "add");
    using _restore = {
      [Symbol.dispose]: () => {
        addToast.mockRestore();
        vi.useRealTimers();
      },
    };
    const ran = {
      ...task,
      threadId: null,
      lastRunAt: "2026-09-17T08:00:30.000Z",
      lastRunStatus: "succeeded" as const,
    };
    state.tasks = [ran];
    state.run.mockReturnValue(
      Effect.succeed({ task: ran, threadId: ThreadId.make("started-thread") }),
    );
    await using screen = await render(<ScheduledTasksSettings />);
    await expect.element(screen.getByText("Last run just now")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Actions for Review issues" }));
    await userEvent.click(page.getByRole("menuitem", { name: "Run now" }));
    await vi.waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Run started",
          actionProps: expect.objectContaining({ children: "Open thread" }),
        }),
      ),
    );
  });

  it.each([false])(
    "keeps model options when the same model is reselected (existing task: %s)",
    async (editing) => {
      const selection = setupEffortTask();
      await using screen = await render(
        <ScheduledTasksSettings {...(editing ? { taskId: task.id } : {})} />,
      );
      if (!editing) {
        await screen.getByRole("button", { name: "New task" }).click();
        await page.getByRole("combobox", { name: "Workspace" }).click();
        await page.getByRole("option", { name: "Use the project checkout" }).click();
      }
      await fillTitleAndPrompt();
      await page.getByRole("button", { name: "GPT-5.4", exact: true }).click();
      await page.getByRole("option", { name: /GPT-5.4/ }).click();
      await expect.element(page.getByRole("button", { name: "High", exact: true })).toBeVisible();
      await page.getByRole("button", { name: editing ? "Save task" : "Create task" }).click();
      await vi.waitFor(() =>
        expect(state.upsert).toHaveBeenLastCalledWith(expect.anything(), {
          environmentId,
          input: expect.objectContaining({ modelSelection: selection }),
        }),
      );
    },
  );

  it("says what holds a task back and folds an error it does not know", async () => {
    setup();
    const held =
      "A previous occurrence is held in the thread queue. Resume or remove it to run this task again.";
    state.tasks = [
      { ...task, lastRunStatus: "failed", lastRunError: held },
      {
        ...task,
        id: ScheduledTaskId.make("weekly"),
        title: "Weekly report",
        lastRunStatus: "failed",
        lastRunError: "spawn ENOENT",
      },
    ];
    taskLists.set(
      environmentId,
      Atom.make<AsyncResult.AsyncResult<TaskList>>(
        AsyncResult.success({ tasks: state.tasks, timeZone: "UTC" }),
      ),
    );
    await using _screen = await render(<ScheduledTasksSettings />);
    await expect.element(page.getByText(held)).toBeVisible();
    await expect.element(page.getByText("spawn ENOENT")).not.toBeInTheDocument();
    await page.getByRole("button", { name: "The last run failed" }).click();
    await expect.element(page.getByText("spawn ENOENT")).toBeVisible();
  });

  it("lets a client that may only look read a task without offering changes", async () => {
    setup();
    state.readOnly = true;
    permissions.set(environmentId, Atom.make(false));
    await using screen = await render(<ScheduledTasksSettings />);
    await expect
      .element(screen.getByText("This connection can view scheduled tasks but cannot change them."))
      .toBeVisible();
    expect(screen.getByRole("button", { name: /^Actions for/ }).query()).toBeNull();
    await screen.getByRole("button", { name: "Review issues" }).click();
    const dialog = page.getByRole("dialog");
    await expect
      .element(dialog.getByRole("textbox", { name: "Prompt", exact: true }))
      .toHaveValue(task.prompt);
    await expect
      .element(dialog.getByRole("textbox", { name: "Prompt", exact: true }))
      .toHaveAttribute("readonly");
    await expect.element(dialog.getByRole("combobox", { name: "Project" })).toBeDisabled();
    expect(dialog.getByRole("button", { name: "Save task" }).query()).toBeNull();
  });

  it("shows the URL of a new webhook task before the editor closes", async () => {
    setupEffortTask();
    const created: ScheduledTask = {
      ...task,
      id: ScheduledTaskId.make("hook"),
      schedule: { type: "webhook", signature: null },
      webhook: { path: "/hooks/new-token", hasSecret: false },
    };
    state.upsert.mockReturnValue(Effect.succeed({ task: created }));
    await using screen = await render(<ScheduledTasksSettings />);
    await screen.getByRole("button", { name: "New task" }).click();
    await page.getByRole("combobox", { name: "Workspace" }).click();
    await page.getByRole("option", { name: "Use the project checkout" }).click();
    await page.getByRole("button", { name: "On webhook" }).click();
    await fillTitleAndPrompt();
    await page.getByRole("button", { name: "Create task" }).click();

    const url = page.getByRole("textbox", { name: "Webhook URL" });
    await expect.element(url).toHaveValue("http://laptop.example:3737/hooks/new-token");
    await expect.element(url).toHaveFocus();
    await page.getByRole("button", { name: "Done" }).click();
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  });

  it("names the time zone a one-time run is entered in", async () => {
    setup();
    await using screen = await render(<ScheduledTasksSettings />);
    await screen.getByRole("button", { name: "New task" }).click();
    await page.getByRole("button", { name: "Once", exact: true }).click();
    const zone = scheduleTimeZoneLabel(new Intl.DateTimeFormat().resolvedOptions().timeZone)!;
    await expect.element(page.getByLabelText("Run on")).toHaveAccessibleDescription(zone);
  });

  it.each([
    { destination: "a chosen thread", threadId: task.threadId, asks: false },
    { destination: "a new thread", threadId: null, asks: true },
  ])(
    "asks where to work only if no thread decides it: $destination",
    async ({ threadId, asks }) => {
      setupEffortTask();
      state.tasks = [{ ...task, threadId }];
      await using _screen = await render(<ScheduledTasksSettings taskId={task.id} />);
      await expect.element(page.getByRole("combobox", { name: "Project" })).toBeVisible();
      expect(page.getByRole("combobox", { name: "Workspace" }).query() !== null).toBe(asks);
    },
  );

  it("marks the fields that are missing and clears each mark once it is filled in", async () => {
    setupEffortTask();
    await using screen = await render(<ScheduledTasksSettings />);
    await screen.getByRole("button", { name: "New task" }).click();
    await page.getByRole("combobox", { name: "Workspace" }).click();
    await page.getByRole("option", { name: "Use the project checkout" }).click();
    const name = page.getByRole("textbox", { name: "Name" });
    const prompt = page.getByRole("textbox", { name: "Prompt", exact: true });
    await page.getByRole("button", { name: "Create task" }).click();

    await expect.element(page.getByText("Enter a name.")).toBeVisible();
    await expect.element(page.getByText("Enter a prompt.")).toBeVisible();
    await expect.element(name).toHaveFocus();
    expect(state.upsert).not.toHaveBeenCalled();

    await userEvent.fill(name, "Morning review");
    await expect.element(page.getByText("Enter a name.")).not.toBeInTheDocument();
    await expect.element(prompt).toHaveAttribute("aria-invalid", "true");
  });

  it("lets the last day go, says that one is needed and does not save without it", async () => {
    setupEffortTask();
    state.tasks = [
      {
        ...task,
        threadId: null,
        schedule: { type: "fixed_time", timeOfDay: "09:00", weekdays: [3] },
      },
    ];
    await using _screen = await render(<ScheduledTasksSettings taskId={task.id} />);
    const days = page.getByRole("group", { name: "Days to run" });
    await days.getByRole("button", { name: "Wed" }).click();
    await expect.element(page.getByText("Choose at least one day.")).toBeVisible();
    await page.getByRole("button", { name: "Save task" }).click();
    await expect.element(days.getByRole("button", { name: "Mon" })).toHaveFocus();
    expect(state.upsert).not.toHaveBeenCalled();

    await userEvent.keyboard("{Enter}");
    await expect.element(page.getByText("Choose at least one day.")).not.toBeInTheDocument();
    await page.getByRole("button", { name: "Save task" }).click();
    await vi.waitFor(() =>
      expect(state.upsert).toHaveBeenLastCalledWith(expect.anything(), {
        environmentId,
        input: expect.objectContaining({
          schedule: { type: "fixed_time", timeOfDay: "09:00", weekdays: [1] },
        }),
      }),
    );
  });

  it("tells two workstations of one name apart once one is chosen", async () => {
    setup();
    state.secondary = true;
    state.secondaryLabel = "Laptop";
    await using screen = await render(<ScheduledTasksSettings />);
    await screen.getByRole("button", { name: "New task" }).click();
    await expect.element(page.getByLabelText("Runs on")).toHaveTextContent("Laptop · laptop");
  });

  it("saves a changed effort and drops options when switching models", async () => {
    const selection = setupEffortTask();
    await using screen = await render(<ScheduledTasksSettings taskId={task.id} />);
    await fillTitleAndPrompt();
    await page.getByRole("button", { name: "High", exact: true }).click();
    await page.getByRole("menuitemradio", { name: /^Low/ }).click();
    await expect.element(page.getByRole("button", { name: "Low", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Save task" }).click();
    await vi.waitFor(() =>
      expect(state.upsert).toHaveBeenLastCalledWith(expect.anything(), {
        environmentId,
        input: expect.objectContaining({
          modelSelection: {
            ...selection,
            options: expect.arrayContaining([{ id: "reasoningEffort", value: "low" }]),
          },
        }),
      }),
    );

    await screen.rerender(<ScheduledTasksSettings />);
    await screen.rerender(<ScheduledTasksSettings taskId={task.id} />);
    await page.getByRole("button", { name: "GPT-5.4", exact: true }).click();
    await page.getByRole("option", { name: /Plain model/ }).click();
    expect(page.getByRole("button", { name: "High", exact: true }).query()).toBeNull();
    await page.getByRole("button", { name: "Save task" }).click();
    await vi.waitFor(() =>
      expect(state.upsert).toHaveBeenLastCalledWith(expect.anything(), {
        environmentId,
        input: expect.objectContaining({
          modelSelection: { instanceId: selection.instanceId, model: "plain" },
        }),
      }),
    );
  });
  it("creates on a permitted secondary and reacts to permission changes", async () => {
    setup();
    state.secondary = true;
    const registry = AtomRegistry.make();
    using _registry = { [Symbol.dispose]: () => registry.dispose() };
    registry.set(permissions.get(environmentId)!, false);
    await using screen = await render(
      <RegistryContext.Provider value={registry}>
        <ScheduledTasksSettings />
      </RegistryContext.Provider>,
    );
    const create = screen.getByRole("button", { name: "New task" });
    await expect.element(create).toBeEnabled();
    await act(() => registry.set(permissions.get(secondaryId)!, false));
    await expect.element(create).toBeDisabled();
    await act(() => registry.set(permissions.get(secondaryId)!, true));
    await expect.element(create).toBeEnabled();
    await create.click();
    await expect.element(page.getByLabelText("Runs on")).toHaveTextContent("Secondary");
  });
});
