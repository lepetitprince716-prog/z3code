import { createMemoryHistory } from "@tanstack/react-router";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { ProjectId, WS_METHODS } from "@t3tools/contracts";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
// The draft route loads ChatView lazily; importing it here keeps its first transform out of the test's timeout.
import "~/components/ChatView";
import { dispatchCommandPalette } from "~/commandPaletteStore";
import { DraftId, useComposerDraftStore } from "~/composerDraftStore";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import {
  ENVIRONMENT_ID,
  PROJECT_ID,
  answerRpc,
  installFakeEnvironment,
  type FakeDriver,
} from "../../../test/fakeEnvironment";
import { render } from "../../../test/render";

// The socket is the only fake layer.
vi.mock(
  "../../../../../packages/client-runtime/src/connection/driver.ts",
  async (importOriginal) => {
    const [actual, { fakeDriver }, Layer] = await Promise.all([
      importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
      import("../../../test/fakeEnvironment"),
      import("effect/Layer"),
    ]);
    return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
  },
);

vi.mock(import("~/rpc/requestLatencyState"), async (original) => ({
  ...(await original()),
  trackRpcRequestSent: () => {},
}));

it.each([{ prompt: "" }, { prompt: "Look at the build log" }])(
  "choosing where a thread runs puts the caret in the composer, with $prompt typed",
  async ({ prompt }) => {
    const scratchProjectId = ProjectId.make("project-scratch");
    using _environment = installFakeEnvironment([], {
      extraProjects: [{ id: scratchProjectId, title: "scratch" }],
      scratchWorkspaceRoot: "/workspace/scratch",
    });
    using _scratchRpc = answerRpc(WS_METHODS.projectsEnsureScratch, () =>
      Effect.succeed({ projectId: scratchProjectId }),
    );
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
    });

    const draft = DraftId.make(`draft-scratch-focus-${prompt.length}`);
    useComposerDraftStore
      .getState()
      .setProjectDraftThreadId(scopeProjectRef(ENVIRONMENT_ID, PROJECT_ID), draft);
    useComposerDraftStore.getState().setPrompt(draft, prompt);

    const router = getRouter(createMemoryHistory({ initialEntries: [`/draft/${draft}`] }));
    await router.load();
    await using _app = await render(<AppRoot router={router} />, {
      // AppRoot brings its own router.
      router: false,
    });

    await expect
      .element(page.getByRole("heading", { name: /^What should we build in / }))
      .toBeVisible();
    const picker = document.querySelector<HTMLElement>("[data-draft-project-trigger]")!;
    picker.focus();
    await userEvent.keyboard("{Enter}");
    await expect.element(page.getByPlaceholder("Search projects…")).toBeVisible();
    await userEvent.keyboard("no pro");
    await expect.element(page.getByRole("option", { name: "No project" })).toBeVisible();
    await userEvent.keyboard("{Enter}");

    await expect
      .element(page.getByRole("heading", { name: "What should we work on?" }))
      .toBeVisible();
    await expect.element(page.getByRole("combobox", { name: "No project" })).toBeVisible();
    await expect.element(page.getByTestId("composer-editor")).toHaveFocus();

    // The stored title of the folder for these threads is not a name to show.
    dispatchCommandPalette({ _tag: "ToggleMode", mode: "content" });
    await expect.element(page.getByPlaceholder("Search in No project")).toBeVisible();
  },
);
