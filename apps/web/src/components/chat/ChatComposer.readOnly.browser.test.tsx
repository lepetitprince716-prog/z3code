import { createMemoryHistory } from "@tanstack/react-router";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
// The first transform of the lazily loaded chat view is slow; here it stays out of the timeouts.
import "~/components/ChatView";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import {
  ENVIRONMENT_ID,
  installFakeEnvironment,
  threadAwaitingAnswer,
  threadAwaitingApproval,
  threadWithHistory,
  type FakeDriver,
} from "../../../test/fakeEnvironment";
import { act, render } from "../../../test/render";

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

// The app keeps the session it first read, so this one has a file of its own.
it("says in the message box that this connection cannot change threads", async () => {
  const thread = threadWithHistory("read-only", 1);
  const waiting = threadAwaitingApproval("read-only-approval", ["vp test export"]).thread;
  const asked = threadAwaitingAnswer("read-only-question").thread;
  using _environment = installFakeEnvironment([thread, waiting, asked], {
    scopes: ["orchestration:read"],
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${thread.id}`] }),
  );
  await router.load();
  // AppRoot brings its own router.
  await using _app = await render(<AppRoot router={router} />, { router: false });
  const reason = "This connection cannot change threads.";
  const editor = page.getByTestId("composer-editor");
  await expect.element(editor).toHaveAttribute("aria-placeholder", reason);

  await userEvent.click(editor);
  await userEvent.keyboard("please continue");
  await expect.element(page.getByRole("status").filter({ hasText: reason })).toBeVisible();

  for (const [{ id }, request] of [
    [waiting, "Run this command?"],
    [asked, "Which region?"],
  ] as const) {
    await act(() =>
      router.navigate({
        to: "/$environmentId/$threadId",
        params: { environmentId: ENVIRONMENT_ID, threadId: id },
      }),
    );
    await expect.element(page.getByText(request).first()).toBeVisible();
    await userEvent.click(editor);
    await userEvent.keyboard("please continue");
    await expect.element(page.getByRole("status").filter({ hasText: reason })).toBeVisible();
    await expect.element(page.getByText(/Sending your message/)).not.toBeInTheDocument();
  }
});
