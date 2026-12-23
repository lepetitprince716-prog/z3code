import {
  AcpRegistryOperationError,
  EnvironmentId,
  ProjectId,
  ProviderDriverKind,
  ProviderInstanceId,
  ThreadId,
  type ServerProvider,
} from "@t3tools/contracts";
import { AsyncResult } from "effect/reactivity";
import type { ComponentProps } from "react";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { act, render } from "../../../test/render";

const commands = vi.hoisted(() => ({
  list: vi.fn(),
  import: vi.fn(),
  delete: vi.fn(),
}));
const grants = vi.hoisted(() => ({ scopes: new Set<string>() }));
const dialogs = vi.hoisted(() => ({ confirm: vi.fn() }));

vi.mock(import("~/state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentScope: ((_id: unknown, scope: string) => grants.scopes.has(scope)) as never,
  readEnvironmentScope: ((_id: unknown, scope: string) => grants.scopes.has(scope)) as never,
}));
vi.mock(import("../../state/use-atom-command"), async (original) => {
  const { serverEnvironment } = await import("../../state/server");
  const byAtom = new Map<unknown, unknown>([
    [serverEnvironment.listAcpRegistrySessions, commands.list],
    [serverEnvironment.importAcpRegistrySession, commands.import],
    [serverEnvironment.deleteAcpRegistrySession, commands.delete],
  ]);
  return {
    ...(await original()),
    useAtomCommand: ((atom: unknown) => byAtom.get(atom)) as never,
  };
});
vi.mock(import("../../localApi"), async (original) => ({
  ...(await original()),
  ensureLocalApi: () => ({ dialogs }) as never,
}));

import { AcpSessionManagementSection } from "./AcpSessionManagementSection";

const environmentId = EnvironmentId.make("remote-device");
const instanceId = ProviderInstanceId.make("acpRegistry_antigravity");
const projectId = ProjectId.make("project-antigravity");
const session = {
  sessionId: "native-session-1",
  cwd: "/workspace/antigravity",
  additionalDirectories: [],
  title: "Native Antigravity session",
  updatedAt: "2026-08-23T00:00:00Z",
  importedThreadId: null,
} as const;
const provider = {
  instanceId,
  driver: ProviderDriverKind.make("acpRegistry"),
  enabled: true,
  installed: true,
  version: "1.0.0",
  status: "ready",
  auth: { status: "authenticated" },
  nativeSessions: { canList: true, canLoad: true, canResume: true, canDelete: true },
  checkedAt: "2026-08-23T00:00:00.000Z",
  models: [],
  slashCommands: [],
  skills: [],
} satisfies ServerProvider;

const project = { id: projectId, title: "Antigravity", workspaceRoot: session.cwd };
const replacement = {
  id: ProjectId.make("replacement"),
  title: "Replacement",
  workspaceRoot: "/replacement",
};
type Projects = ComponentProps<typeof AcpSessionManagementSection>["projects"];

async function renderSection(options: { canList?: boolean; projects?: Projects } = {}) {
  const section = (projects = options.projects ?? [project]) => (
    <AcpSessionManagementSection
      environmentId={environmentId}
      instanceId={instanceId}
      provider={{
        ...provider,
        nativeSessions: { ...provider.nativeSessions, canList: options.canList ?? true },
      }}
      projects={projects}
      readOnly={false}
    />
  );
  const screen = await render(section());
  const button = (label: string) => {
    const found = [...screen.container.querySelectorAll("button")].find(
      (element) => element.textContent === label,
    );
    expect(found, `button ${label}`).toBeDefined();
    return found!;
  };
  return Object.assign(screen, {
    button,
    click: (label: string) => act(async () => button(label).click()),
    setProjects: (projects: Projects) => screen.rerender(section(projects)),
  });
}

function setup() {
  grants.scopes = new Set(["orchestration:read", "orchestration:operate", "providers:manage"]);
  commands.list.mockReset().mockResolvedValue({
    _tag: "Success",
    value: {
      sessions: [session],
      nextCursor: null,
      canLoad: true,
      canResume: true,
      canDelete: true,
    },
  });
  commands.import.mockReset().mockResolvedValue({
    _tag: "Success",
    value: { threadId: ThreadId.make("thread-imported"), imported: true },
  });
  commands.delete.mockReset().mockResolvedValue({
    _tag: "Success",
    value: { deleted: true },
  });
  dialogs.confirm.mockReset().mockResolvedValue(true);
}

it("keeps Delete off and Import retryable after a failed history copy", async () => {
  setup();
  commands.import.mockResolvedValueOnce(
    AsyncResult.fail(
      new AcpRegistryOperationError({
        reason: "session_import_failed",
        message: "Could not import the ACP session history.",
        threadId: ThreadId.make("thread-history-pending"),
      }),
    ),
  );
  await using screen = await renderSection();
  await screen.click("List sessions");
  await screen.click("Import");
  await expect.element(screen.getByRole("button", { name: "Delete", exact: true })).toBeDisabled();
  await expect.element(screen.getByRole("button", { name: "Import", exact: true })).toBeEnabled();
});

it("enables session listing after projects arrive", async () => {
  setup();
  await using screen = await renderSection({ projects: [] });
  await screen.setProjects([project]);
  const action = screen.getByRole("button", { name: "List sessions" });
  await expect.element(action).toBeEnabled();
  await action.click();
  await expect.element(screen.getByText(session.title)).toBeVisible();
  expect(commands.list).toHaveBeenCalledWith({
    environmentId,
    input: { instanceId, projectId },
  });
});

it("names the folder of threads without a project in words", async () => {
  setup();
  await using screen = await renderSection({
    projects: [{ ...project, title: "Scratch", isScratch: true }],
  });
  await expect
    .element(screen.getByRole("combobox", { name: "Project for ACP sessions" }))
    .toHaveTextContent("No project");
});

it("preserves a valid selection and clears a removed project's sessions", async () => {
  setup();
  const second = { id: ProjectId.make("second"), title: "Second", workspaceRoot: "/second" };
  commands.list.mockResolvedValue({
    _tag: "Success",
    value: { sessions: [session], nextCursor: "page-2" },
  });
  await using screen = await renderSection({ projects: [project, second] });
  const selector = screen.getByRole("combobox", { name: "Project for ACP sessions" });
  await selector.click();
  await expect.element(screen.getByRole("option", { name: "Antigravity" })).toHaveFocus();
  await userEvent.keyboard("{ArrowDown}{Enter}");
  await expect.element(selector).toHaveFocus();
  await screen.getByRole("button", { name: "List sessions" }).click();
  await expect.element(screen.getByText(session.title)).toBeVisible();

  await screen.setProjects([project, replacement, second]);
  await expect.element(selector).toHaveTextContent("Second");
  await expect.element(screen.getByText(session.title)).toBeVisible();

  await screen.setProjects([project]);
  await expect.element(screen.getByText(session.title)).not.toBeInTheDocument();
  await expect.element(screen.getByRole("button", { name: "Load more" })).not.toBeInTheDocument();
  await screen.getByRole("button", { name: "List sessions" }).click();
  expect(commands.list).toHaveBeenLastCalledWith({
    environmentId,
    input: { instanceId, projectId },
  });

  await screen.setProjects([second, project]);
  await expect.element(selector).toHaveTextContent("Antigravity");
});
