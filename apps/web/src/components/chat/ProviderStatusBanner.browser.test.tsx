import {
  EnvironmentId,
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
} from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";

import { render } from "../../../test/render";
import { SharedTooltipProvider } from "../ui/shared-tooltip";
import { ProviderStatusBanner } from "./ProviderStatusBanner";

it("says that an agent isn't installed and draws its command as code", async () => {
  const status: ServerProvider = {
    instanceId: ProviderInstanceId.make("codex"),
    driver: ProviderDriverKind.make("codex"),
    enabled: true,
    installed: false,
    version: null,
    status: "error",
    message: "Codex CLI (`codex`) is not installed or not on PATH.",
    auth: { status: "unknown" },
    checkedAt: "2026-09-22T00:00:00Z",
    models: [],
    skills: [],
    slashCommands: [],
  };
  await using screen = await render(
    <SharedTooltipProvider>
      <ProviderStatusBanner
        environmentId={EnvironmentId.make("banner")}
        status={status}
        onDismiss={() => {}}
      />
    </SharedTooltipProvider>,
  );
  await expect.element(screen.getByText("Codex isn't installed", { exact: true })).toBeVisible();
  await expect
    .element(screen.getByText("codex", { exact: true }))
    .toHaveProperty("tagName", "CODE");
  await expect
    .element(screen.getByText("Codex CLI (codex) is not installed or not on PATH."))
    .toBeVisible();
});
