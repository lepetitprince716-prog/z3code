import { createMemoryHistory } from "@tanstack/react-router";
import {
  EventId,
  NodeId,
  type OrchestrationV2TurnItem,
  RunId,
  TurnItemId,
} from "@t3tools/contracts";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import { memo, Profiler } from "react";
import { expect, it, vi } from "vite-plus/test";
import { cdp, page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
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
  pushThreadSnapshot,
  pushThreadShell,
  runningThread,
  threadAwaitingAnswer,
  threadAwaitingApproval,
  type FakeDriver,
  type FakeThread,
} from "../../../test/fakeEnvironment";
import { heldClock } from "../../../test/heldClock";
import { CONTROL, repeatEnter } from "../../../test/heldKey";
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
  await page.viewport(1200, 800);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${thread.id}`] }),
  );
  await router.load();
  // AppRoot brings its own router.
  const screen = await render(<AppRoot router={router} />, { router: false });
  // The thread is on screen once the subscriptions that tests push to are open.
  await expect.element(page.getByTestId("composer-editor")).toBeVisible();
  return screen;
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

/** The request of that index is answered, and leaves the conversation. */
function pushResolved(thread: FakeThread, runId: RunId, index: number) {
  const request = thread.runtimeRequests![index]!;
  pushThreadItem(thread.id, (sequence) => ({
    kind: "event",
    sequence,
    event: {
      id: EventId.make(`event-${sequence}`),
      threadId: thread.id,
      runId,
      nodeId: request.nodeId,
      occurredAt: at(5),
      type: "runtime-request.updated",
      payload: { ...request, status: "resolved", resolvedAt: at(5) },
    },
  }));
}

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
  using clock = heldClock();
  await using _app = await openThread(thread);
  await act(() => pushThreadShell(thread, { status: "running", activeRunId: live.id }));
  await expect.element(page.getByText("Run this command?").first()).toBeVisible();
  await expect.element(page.getByText("Needs approval").first()).toBeVisible();
  await userEvent.click(page.getByTestId("composer-editor"));

  // A key pressed as the request opens was meant for something else.
  clock.skip(600);
  await userEvent.keyboard("wait");
  await expect
    .element(page.getByText("Sending your message declines these requests."))
    .toBeVisible();
  await userEvent.keyboard("{Control>}{Backspace}{/Control}");
  clock.hold();
  await userEvent.keyboard("{Control>}a{/Control}{Backspace}");
  // The press after the one that emptied the box was meant for the box as well. It belongs to
  // the request all the same, so it does not start a new line in there.
  await userEvent.keyboard("{Control>}{Backspace}{/Control}");
  await userEvent.keyboard("{Control>}{Enter}{/Control}");
  expect(decisions()).toEqual([]);
  expect(page.getByTestId("composer-editor").element().querySelectorAll("p")).toHaveLength(1);

  clock.skip(600);
  await userEvent.keyboard("{Control>}{Enter}{/Control}");
  await vi.waitFor(() => expect(decisions()).toEqual([[requests[0], "accept"]]));

  clock.hold();
  await page.getByRole("button", { expanded: false, name: /git push/ }).click();
  await userEvent.click(page.getByTestId("composer-editor"));
  await userEvent.keyboard("{Control>}{Backspace}{/Control}");
  expect(decisions()).toHaveLength(1);
  clock.skip(600);
  await userEvent.keyboard("{Control>}{Backspace}{/Control}");
  await vi.waitFor(() =>
    expect(decisions()).toEqual([
      [requests[0], "accept"],
      [requests[1], "decline"],
    ]),
  );
});

it("asks for the answer to a question before it offers to decline a command", async () => {
  const { thread } = threadAwaitingAnswer("question-first", ["vp test export"]);
  using _environment = installFakeEnvironment([thread]);
  await using _app = await openThread(thread);
  await expect.element(page.getByText("Which region?").first()).toBeVisible();
  await expect
    .element(page.getByTestId("composer-editor"))
    .toHaveAttribute("aria-placeholder", "Choose an option above, or type your own answer");
});

const answers = () =>
  dispatchedCommands().flatMap((command) =>
    command.type === "runtime-request.respond" && "answers" in command ? [command.answers] : [],
  );

it("answers an optional question from the message box only with what is chosen or typed", async () => {
  const { thread } = threadAwaitingAnswer("optional", ["vp test export"]);
  using _environment = installFakeEnvironment([thread], { acceptCommands: true });
  await using _app = await openThread(thread);
  await expect.element(page.getByText("Which region?").first()).toBeVisible();
  const editor = page.getByTestId("composer-editor");
  await userEvent.click(editor);
  await userEvent.keyboard("{Enter}");

  // An option of the folded question is out of sight, so the message box does not send it.
  await page.getByRole("button", { name: /eu/ }).click();
  await expect
    .element(editor)
    .toHaveAttribute(
      "aria-placeholder",
      "Type your own answer, or leave this blank to use the selected option",
    );
  await page.getByRole("button", { expanded: false, name: /vp test export/ }).click();
  await userEvent.click(editor);
  await userEvent.keyboard("{Enter}");
  expect(answers()).toEqual([]);

  await page.getByRole("button", { expanded: false, name: /Which region/ }).click();
  await userEvent.click(editor);
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(answers()).toEqual([{ region: "eu" }]));
});

it("sends an optional question unanswered from its own button", async () => {
  const { thread } = threadAwaitingAnswer("skipped");
  using _environment = installFakeEnvironment([thread], { acceptCommands: true });
  await using _app = await openThread(thread);
  await page.getByRole("button", { name: "Submit", exact: true }).click();
  await vi.waitFor(() => expect(answers()).toEqual([{}]));
});

it("adds no lines to the message box while the key that approved is still held", async () => {
  const { thread, live, requests } = threadAwaitingApproval("held", ["vp test export"]);
  using _environment = installFakeEnvironment([thread], { acceptCommands: true });
  using clock = heldClock();
  await using _app = await openThread(thread);
  await expect.element(page.getByText("Run this command?").first()).toBeVisible();
  const editor = page.getByTestId("composer-editor");
  await userEvent.click(editor);
  clock.skip(600);
  await userEvent.keyboard("{Control>}{Enter>}");
  await vi.waitFor(() => expect(decisions()).toEqual([[requests[0], "accept"]]));
  await act(() => pushResolved(thread, live.id, 0));
  await expect.element(page.getByText("Run this command?")).not.toBeInTheDocument();
  await repeatEnter(CONTROL);
  await repeatEnter();
  await userEvent.keyboard("{/Enter}{/Control}");
  expect(editor.element().querySelectorAll("p")).toHaveLength(1);
  await userEvent.keyboard("{Shift>}{Enter}{/Shift}");
  await vi.waitFor(() => expect(editor.element().querySelectorAll("p")).toHaveLength(2));
});

it("shows a key for a queued message that the waiting request does not take", async () => {
  const { thread, live } = threadAwaitingApproval("queued-hint", ["vp test export"]);
  const queued = { ...live, id: RunId.make("queued-hint-run"), ordinal: 3 };
  const busy: FakeThread = {
    ...thread,
    runs: [
      thread.runs[0]!,
      { ...live, status: "preparing", completedAt: null },
      { ...queued, status: "queued", startedAt: null, completedAt: null },
    ],
  };
  const keys = async () =>
    [
      ...page
        .getByRole("button", { name: /^Send now/ })
        .element()
        .querySelectorAll("kbd"),
    ].map((key) => key.textContent);
  using _environment = installFakeEnvironment([busy]);
  await using _app = await openThread(busy);
  await expect.element(page.getByText("Run this command?").first()).toBeVisible();
  await vi.waitFor(async () => expect(await keys()).toContain("Shift"));
  await act(() => pushResolved(thread, live.id, 0));
  await vi.waitFor(async () => expect(await keys()).not.toContain("Shift"));
});

it("lets the last request fade where it stood while the message box is already in place", async () => {
  const { thread, live } = threadAwaitingApproval("leaving", ["vp test export"]);
  using _environment = installFakeEnvironment([thread]);
  await using screen = await openThread(thread);
  await expect.element(page.getByText("Run this command?").first()).toBeVisible();
  const card = screen.container.querySelector("[data-your-turn-card]")!;
  const { top } = card.getBoundingClientRect();
  let copy: { top: number; reachable: boolean; takenForNew: boolean } | null = null;
  const seen = new MutationObserver((records) => {
    for (const node of records.flatMap((record) => [...record.addedNodes])) {
      if (node instanceof HTMLElement && node.textContent?.includes("vp test export") && node.inert)
        copy = {
          top: node.getBoundingClientRect().top,
          reachable: !node.ariaHidden,
          takenForNew: node.hasAttribute("data-composer-banner-surface"),
        };
    }
  });
  seen.observe(screen.container, { subtree: true, childList: true });
  await act(() => pushResolved(thread, live.id, 0));
  await vi.waitFor(() => expect(copy).toEqual({ top, reachable: false, takenForNew: false }));
  expect(screen.container.querySelector("[data-your-turn-card]")).toBeNull();
  await vi.waitFor(() =>
    expect(screen.container.querySelector("[data-slot=composer-shell] > [inert]")).toBeNull(),
  );
  seen.disconnect();
});

it("keeps the last request where it fades, at its place in the text, when the next one comes", async () => {
  const command = Array.from({ length: 30 }, (_, line) => `echo line ${line}`).join("\n");
  const { thread, live } = threadAwaitingApproval("followed", [command, "git push origin main"]);
  const first = { ...thread, runtimeRequests: thread.runtimeRequests!.slice(0, 1) };
  using _environment = installFakeEnvironment([first]);
  await using screen = await openThread(first);
  await expect.element(page.getByText("Run this command?").first()).toBeVisible();
  const card = screen.container.querySelector("[data-your-turn-card]")!;
  const scrolled = (root: Element) =>
    [...root.querySelectorAll("*")].map((part) => part.scrollTop).filter((top) => top > 0);
  for (const part of card.querySelectorAll("*")) part.scrollTop = 60;
  const [{ bottom }, places] = [card.getBoundingClientRect(), scrolled(card)];
  expect(places).not.toEqual([]);

  const copy = () => screen.container.querySelector("[data-slot=composer-shell] > [inert]")!;
  await act(() => pushResolved(first, live.id, 0));
  await vi.waitFor(() => expect(copy()).not.toBeNull());
  for (const fade of copy().getAnimations()) fade.pause();
  expect(scrolled(copy())).toEqual(places);
  await act(() =>
    pushThreadSnapshot({ ...thread, runtimeRequests: thread.runtimeRequests!.slice(1) }),
  );
  await expect.element(page.getByText("git push origin main").first()).toBeVisible();
  expect(copy().getBoundingClientRect().bottom).toBeCloseTo(bottom, 0);
});

it("keeps a waiting request, its answers, the message box and Stop inside a short window", async () => {
  const { thread } = threadAwaitingApproval("short-window", [
    Array.from({ length: 30 }, (_, line) => `echo line ${line}`).join("\n"),
    "git push origin main",
    "git push origin next",
  ]);
  using _environment = installFakeEnvironment([thread]);
  await using screen = await openThread(thread);
  await expect.element(page.getByText("Run this command?").first()).toBeVisible();
  await userEvent.click(page.getByTestId("composer-editor"));
  await cdp().send("Input.insertText", { text: "a long draft ".repeat(80) });
  const top = screen.container
    .querySelector("[data-chat-column] header")!
    .getBoundingClientRect().bottom;
  for (const [width, height] of [
    [720, 450],
    [844, 390],
    [390, 667],
  ] as const) {
    await page.viewport(width, height);
    await vi.waitFor(() => {
      for (const element of [
        screen.container.querySelector("[data-chat-composer-form]")!,
        page.getByRole("button", { name: "Decline", exact: true }).element(),
        page.getByRole("button", { name: "Approve", exact: true }).element(),
        page.getByRole("button", { name: /^Stop/ }).element(),
      ]) {
        const box = element.getBoundingClientRect();
        expect(box.top).toBeGreaterThanOrEqual(top);
        expect(box.bottom).toBeLessThanOrEqual(height);
      }
    });
  }
});
