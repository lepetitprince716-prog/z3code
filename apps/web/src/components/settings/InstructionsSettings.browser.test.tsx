import { RegistryProvider } from "@effect/atom-react";
import {
  EnvironmentId,
  InstructionFileId,
  ProviderInstanceId,
  type InstructionFile,
  type InstructionsOverview,
} from "@t3tools/contracts";
import { createContext, use } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";

type Phase = "connected" | "reconnecting";
const PhaseContext = createContext<Phase>("connected");
const newFile: InstructionFile = {
  id: InstructionFileId.make("agents"),
  path: "~/AGENTS.md",
  scope: "user",
  exists: false,
  editable: true,
  previous: false,
  styleBlock: false,
  tools: [],
};
const laptopId = EnvironmentId.make("laptop");
const laptop = (phase: Phase) => ({
  environmentId: laptopId,
  label: "laptop",
  connection: { phase },
});

vi.mock(import("../../state/environments"), async (original) => ({
  ...(await original()),
  useEnvironment: (() => laptop(use(PhaseContext))) as never,
}));
vi.mock(import("./SettingsScopeContext"), async (original) => ({
  ...(await original()),
  useSettingsScope: (() => {
    const phase = use(PhaseContext);
    return {
      scope: { kind: "environment", environmentIds: [laptopId] },
      environment: phase === "connected" ? laptop(phase) : null,
      environments: [laptop(phase)],
    };
  }) as never,
}));
vi.mock(import("../../state/server"), async (original) => {
  const actual = await original();
  const { AsyncResult, Atom } = await import("effect/reactivity");
  const overview = (): InstructionsOverview => ({
    files: [
      {
        ...newFile,
        tools: ["codex", "claude"].map((id) => ({
          instanceId: ProviderInstanceId.make(id),
          via: "direct" as const,
        })),
      },
    ],
    tools: [],
    leaks: [],
  });
  const read = Atom.make(() => AsyncResult.success(overview()));
  return {
    ...actual,
    serverEnvironment: { ...actual.serverEnvironment, instructions: (() => read) as never },
  };
});

import { InstructionFileEditor, InstructionsSettingsPanel } from "./InstructionsSettings";

it("asks before Escape throws away what was typed", async () => {
  const onClose = vi.fn();
  await using _screen = await render(
    <InstructionFileEditor
      target={{ environmentId: EnvironmentId.make("laptop"), projectId: undefined }}
      file={newFile}
      styleBlock={false}
      peers={[]}
      onClose={onClose}
      onSaved={vi.fn()}
    />,
  );
  await expect.element(page.getByRole("textbox")).toHaveFocus();

  await userEvent.keyboard("Run the tests.{Escape}");
  await expect.element(page.getByText("Discard your changes?")).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Keep editing" })).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByRole("textbox")).toHaveFocus();
  await expect.element(page.getByRole("textbox")).toHaveValue("Run the tests.");
  expect(onClose).not.toHaveBeenCalled();

  await userEvent.keyboard("{Escape}");
  await page.getByRole("button", { name: "Discard", exact: true }).click();
  expect(onClose).toHaveBeenCalledOnce();
});

it("keeps what was typed when the file appears on disk meanwhile", async () => {
  const editor = (exists: boolean) => (
    <InstructionFileEditor
      target={{ environmentId: EnvironmentId.make("laptop"), projectId: undefined }}
      file={{ ...newFile, exists }}
      styleBlock={false}
      peers={[]}
      onClose={vi.fn()}
      onSaved={vi.fn()}
    />
  );
  await using screen = await render(editor(false));
  await page.getByRole("textbox").fill("Run the tests.");
  await screen.rerender(editor(true));
  await expect.element(page.getByRole("textbox")).toHaveValue("Run the tests.");
});

it("keeps an open file, but offers no save, while its workstation is away", async () => {
  const panel = (phase: Phase) => (
    <RegistryProvider>
      <PhaseContext value={phase}>
        <InstructionsSettingsPanel />
      </PhaseContext>
    </RegistryProvider>
  );
  await using screen = await render(panel("connected"));
  await page.getByRole("button", { name: "Create" }).click();
  await page.getByRole("textbox", { name: /AGENTS/ }).fill("Run the tests.");

  await screen.rerender(panel("reconnecting"));
  await expect.element(page.getByText(/laptop is not connected/)).toBeVisible();
  await expect.element(page.getByRole("textbox", { name: /AGENTS/ })).toHaveValue("Run the tests.");
  await expect.element(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();

  await screen.rerender(panel("connected"));
  await expect.element(page.getByRole("textbox", { name: /AGENTS/ })).toHaveValue("Run the tests.");
  await expect.element(page.getByRole("button", { name: "Save", exact: true })).toBeEnabled();
});
