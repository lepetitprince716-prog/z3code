import { createMemoryHistory } from "@tanstack/react-router";
import { EventId, NodeId, type OrchestrationV2TurnItem, TurnItemId } from "@t3tools/contracts";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import { memo, Profiler } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
// The first transform of the lazily loaded chat view is slow; here it stays out of the timeouts.
import "~/components/ChatView";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import {
  at,
  dispatchedCommands,
  ENVIRONMENT_ID,
  installFakeEnvironment,
  pushThreadItem,
  pushThreadShell,
  runningThread,
  threadAwaitingApproval,
  type FakeDriver,
  type FakeThread,
} from "../../../test/fakeEnvironment";
import { act, render } from "../../../test/render";

const composer = vi.hoisted(() => ({ renders: 0 }));

// Counts commits inside the composer. The wrapper compares props as the composer's own memo
// does, so a changed prop counts and a render of the chat view around it does not.
vi.mock(import("./ChatComposer"), async (importOriginal) => {
  const actual = await importOriginal();
  const ChatComposer = memo(function CountedComposer(props) {
    return (
      <Profiler id="composer" onRender={() => (composer.renders += 1)}>
        <actual.ChatComposer {...props} />
      </Profiler>
    );
  }) as typeof actual.ChatComposer;
  return { ...actual, ChatComposer };
});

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

async function openThread(thread: FakeThread) {
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${thread.id}`] }),
  );
  await router.load();
  // AppRoot brings its own router.
  return render(<AppRoot router={router} />, { router: false });
}

it("does not re-render while a turn streams its reply and its steps", async () => {
  const { thread, live, reply } = runningThread("streaming-composer");
  using _environment = installFakeEnvironment([thread]);
  await using _app = await openThread(thread);
  const shell = { status: "running", activeRunId: live.id } as const;
  await act(() => pushThreadShell(thread, shell));
  await userEvent.click(page.getByTestId("composer-editor"));
  await userEvent.keyboard("a follow-up");
  await expect.element(page.getByRole("button", { name: "Steer message" })).toBeVisible();
  const settled = composer.renders;

  let text = "Reading";
  const append = (chunk: string) => {
    pushThreadItem(thread.id, (sequence) => ({
      kind: "text-delta",
      sequence,
      target: "turn-item",
      id: reply.id,
      offset: text.length,
      chunk,
      occurredAt: at(1),
      updatedAt: at(1),
    }));
    text += chunk;
  };
  await act(() => append(" the exporter"));
  await expect.element(page.getByText("Reading the exporter")).toBeVisible();
  await act(() => append(" and its test"));
  await expect.element(page.getByText("Reading the exporter and its test")).toBeVisible();

  const command = {
    ...reply,
    id: TurnItemId.make("streaming-composer-command"),
    ordinal: 9,
    startedAt: at(2),
    updatedAt: at(2),
    type: "command_execution",
    status: "running",
    completedAt: null,
    input: "vp test export",
  } satisfies OrchestrationV2TurnItem;
  const step = (payload: OrchestrationV2TurnItem) =>
    pushThreadItem(thread.id, (sequence) => ({
      kind: "event",
      sequence,
      event: {
        id: EventId.make(`event-${sequence}`),
        threadId: thread.id,
        runId: live.id,
        nodeId: NodeId.make("node-streaming-composer"),
        occurredAt: at(2),
        type: "turn-item.updated",
        payload,
      },
    }));
  await act(() => step(command));
  await act(() => step({ ...command, status: "completed", completedAt: at(3), updatedAt: at(3) }));
  await act(() =>
    pushThreadShell(thread, {
      ...shell,
      itemCount: thread.items.length + 1,
      updatedAt: at(3),
    }),
  );
  expect(composer.renders).toBe(settled);
});

const decisions = () =>
  dispatchedCommands().flatMap((command) =>
    command.type === "runtime-request.respond" ? [[command.requestId, command.decision]] : [],
  );

it("approves and declines from the keyboard while the message box is empty", async () => {
  const { thread, live, requests } = threadAwaitingApproval("keyboard-approval", [
    "vp test export",
    "git push origin main",
  ]);
  using _environment = installFakeEnvironment([thread], { acceptCommands: true });
  const now = performance.now.bind(performance);
  let skipped = 0;
  let heldAt: number | null = null;
  using _clock = vi.spyOn(performance, "now").mockImplementation(() => (heldAt ?? now()) + skipped);
  await using _app = await openThread(thread);
  await act(() => pushThreadShell(thread, { status: "running", activeRunId: live.id }));
  await expect.element(page.getByText("Run this command?").first()).toBeVisible();
  await expect.element(page.getByText("Needs approval").first()).toBeVisible();
  await userEvent.click(page.getByTestId("composer-editor"));

  // A key pressed as the request opens was meant for something else.
  skipped += 600;
  await userEvent.keyboard("wait");
  await expect.element(page.getByText("Sending your message declines this request.")).toBeVisible();
  await userEvent.keyboard("{Control>}{Backspace}{/Control}");
  await userEvent.keyboard("{Control>}a{/Control}{Backspace}");
  expect(decisions()).toEqual([]);

  await userEvent.keyboard("{Control>}{Enter}{/Control}");
  await vi.waitFor(() => expect(decisions()).toEqual([[requests[0], "accept"]]));

  // On a busy machine these steps alone can take longer than the request ignores keys.
  heldAt = now();
  await page.getByRole("button", { expanded: false, name: /git push/ }).click();
  await userEvent.click(page.getByTestId("composer-editor"));
  await userEvent.keyboard("{Control>}{Backspace}{/Control}");
  expect(decisions()).toHaveLength(1);
  heldAt = null;
  skipped += 600;
  await userEvent.keyboard("{Control>}{Backspace}{/Control}");
  await vi.waitFor(() =>
    expect(decisions()).toEqual([
      [requests[0], "accept"],
      [requests[1], "decline"],
    ]),
  );
});
