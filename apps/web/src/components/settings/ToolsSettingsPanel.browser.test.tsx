import { EnvironmentId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

vi.mock(import("../../state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentScope: () => false,
}));
vi.mock(import("./SettingsScopeContext"), async (original) => ({
  ...(await original()),
  useSettingsScope: (() => ({
    environment: { environmentId: EnvironmentId.make("test") },
    scope: { kind: "global" },
    target: null,
  })) as never,
}));

import { render } from "../../../test/render";
import { ToolsSettingsPanel } from "./ToolsSettingsPanel";

it("says why a connection without permission sees no tools", async () => {
  await using _screen = await render(<ToolsSettingsPanel />);
  await expect
    .element(page.getByText("This connection cannot see the tools on this workstation."))
    .toBeVisible();
});
