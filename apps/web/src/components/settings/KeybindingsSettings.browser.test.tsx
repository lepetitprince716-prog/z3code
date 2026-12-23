import "~/index.css";

import { RegistryProvider } from "@effect/atom-react";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { compileResolvedKeybindingsConfig } from "@t3tools/shared/keybindings";
import * as atomCommands from "../../state/use-atom-command";

const session = vi.hoisted(() => ({ canWrite: true }));

vi.mock(import("../../state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentScope: () => true,
  useEnvironmentsWithScope: ((environments: ReadonlyArray<{ environmentId: string }>) =>
    new Set(
      session.canWrite ? environments.map(({ environmentId }) => environmentId) : [],
    )) as never,
  readEnvironmentScope: () => true,
}));
vi.mock(import("../../state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: vi.fn(() => vi.fn()) as never,
}));
vi.mock(import("./SettingsScopeContext"), async (original) => ({
  ...(await original()),
  useSettingsScope: (() => {
    const environment = {
      environmentId: "env",
      label: "Build workstation",
      serverConfig: {
        keybindings: compileResolvedKeybindingsConfig([
          { command: "composer.sendBackground", key: "mod+alt+enter", when: "false" },
          { command: "commandPalette.toggle", key: "mod+alt+p" },
        ]),
        keybindingsConfigPath: null,
        availableEditors: [],
      },
    };
    return {
      scope: { kind: "environment" },
      environment,
      environments: [environment],
      connectedEnvironments: [environment],
      settingsEnvironments: [environment],
      targets: [],
      target: null,
    };
  }) as never,
}));
import { KeybindingsSettingsPanel } from "./KeybindingsSettings";

it("unassigns a default shortcut and restores its condition when one is assigned again", async () => {
  const mutate = vi.fn(async () => ({ _tag: "Success", value: [] }));
  await vi.mocked(atomCommands.useAtomCommand).withImplementation(
    () => mutate as never,
    async () => {
      await using screen = await render(<KeybindingsSettingsPanel />);

      await screen.getByRole("button", { name: "Actions for Sidebar: Toggle" }).click();
      await screen.getByRole("menuitem", { name: "Unassign" }).click();
      expect(mutate).toHaveBeenLastCalledWith({
        environmentId: "env",
        input: {
          command: "sidebar.toggle",
          key: "mod+b",
          when: "false",
          replace: { command: "sidebar.toggle", key: "mod+b" },
        },
      });

      const unassigned = screen.getByRole("button", {
        name: "Edit shortcut for Composer: Start in background: Unassigned",
      });
      const save = screen.getByRole("button", { name: "Save" });
      await unassigned.click();
      await userEvent.keyboard("{Control>}{Alt>}j{/Alt}{/Control}");
      await expect.element(save).toBeVisible();
      await userEvent.keyboard("{Escape}");
      await expect.element(save).not.toBeInTheDocument();

      await unassigned.click();
      await userEvent.keyboard("{Control>}{Alt>}j{/Alt}{/Control}");
      await save.click();
      expect(mutate).toHaveBeenLastCalledWith({
        environmentId: "env",
        input: expect.objectContaining({
          command: "composer.sendBackground",
          when: "composerFocus && draftThreadRoute",
          replace: { command: "composer.sendBackground", key: "mod+alt+enter", when: "false" },
        }),
      });
    },
  );
});

it("unassigns a shortcut the user changed instead of bringing its default back", async () => {
  const mutate = vi.fn(async () => ({ _tag: "Success", value: [] }));
  await vi.mocked(atomCommands.useAtomCommand).withImplementation(
    () => mutate as never,
    async () => {
      await using screen = await render(<KeybindingsSettingsPanel />);
      await screen.getByRole("button", { name: "Actions for Command palette: Toggle" }).click();
      await expect
        .element(screen.getByRole("menuitem", { name: "Reset to default" }))
        .toBeVisible();
      await screen.getByRole("menuitem", { name: "Unassign" }).click();
      expect(mutate).toHaveBeenLastCalledWith({
        environmentId: "env",
        input: {
          command: "commandPalette.toggle",
          key: "mod+k",
          when: "false",
          replace: { command: "commandPalette.toggle", key: "mod+alt+p" },
        },
      });
    },
  );
});

it("re-enables Save when a When editor closes on an expression it could not parse", async () => {
  await using screen = await render(
    <RegistryProvider>
      <KeybindingsSettingsPanel />
    </RegistryProvider>,
  );
  const whenTrigger = screen.getByRole("button", { name: "Edit when clause for Terminal: Toggle" });
  const expression = screen.getByRole("textbox", { name: "When expression" });

  await screen.getByRole("button", { name: "Actions for Terminal: Toggle" }).click();
  await screen.getByRole("menuitem", { name: "Edit condition…" }).click();
  await userEvent.type(expression, "terminalFocus");
  await userEvent.type(expression, " &&");
  await expect.element(screen.getByRole("button", { name: "Save" })).toBeDisabled();

  await userEvent.keyboard("{Escape}");
  await whenTrigger.click();

  await expect.element(expression).toHaveValue("terminalFocus");
  await expect.element(screen.getByRole("button", { name: "Save" })).toBeEnabled();
});

it("marks the shortcuts a browser tab keeps for itself", async () => {
  await using screen = await render(<KeybindingsSettingsPanel />);
  const row = (command: string) =>
    screen
      .getByRole("button", { name: `Actions for ${command}` })
      .element()
      .closest("[data-slot=settings-row]")?.textContent;

  await expect.element(screen.getByText("Sidebar: Toggle")).toBeVisible();
  expect(row("Terminal: Close")).toContain("A browser tab keeps this one");
  expect(row("Sidebar: Toggle")).not.toContain("A browser tab keeps this one");
});

it("shows the keys, and no way to change them, to a connection that may only look", async () => {
  session.canWrite = false;
  using _restore = {
    [Symbol.dispose]() {
      session.canWrite = true;
    },
  };
  await using screen = await render(<KeybindingsSettingsPanel />);
  await expect.element(screen.getByText("Custom", { exact: true }).first()).toBeVisible();
  expect(document.querySelectorAll("[data-keybinding-row] button")).toHaveLength(0);
  expect(document.querySelectorAll("[data-keybinding-row] kbd").length).toBeGreaterThan(0);
});
