import { createMemoryHistory } from "@tanstack/react-router";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { ORCHESTRATION_V2_WS_METHODS, ThreadId } from "@t3tools/contracts";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { cdp, page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { AppRoot } from "~/AppRoot";
// The route loads ChatView lazily, and its first transform outlasts a test.
import "~/components/ChatView";
import { DraftId, useComposerDraftStore } from "~/composerDraftStore";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import {
  ENVIRONMENT_ID,
  PROJECT_ID,
  answerRpc,
  at,
  installFakeEnvironment,
  pushThreadShell,
  pushThreadSnapshot,
  threadAwaitingApproval,
  threadWithHistory,
  type FakeDriver,
  type FakeThread,
} from "../../../test/fakeEnvironment";
import { emulateReducedMotion } from "../../../test/reducedMotion";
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

/** Records the elements that start a motion, until disposed. */
function watchMotion() {
  const animate = vi.spyOn(Element.prototype, "animate");
  const moved = (selector: string) =>
    animate.mock.contexts.some((element) => (element as Element).matches(selector));
  return { moved, [Symbol.dispose]: () => animate.mockRestore() };
}

/** Long enough to look at a motion while it is under way. */
const SLOW_MS = 400;

async function openThread(thread: FakeThread) {
  localStorage.clear();
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    panelAnimationDurationMs: SLOW_MS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  await page.viewport(1200, 800);
  const pathOf = (target: FakeThread) => `/${ENVIRONMENT_ID}/${target.id}`;
  const history = createMemoryHistory({ initialEntries: [pathOf(thread)] });
  const router = getRouter(history);
  await router.load();
  const app = await render(<AppRoot router={router} />, { router: false });
  await expect.element(page.getByText(`${thread.id}: question 0`).first()).toBeVisible();
  return {
    column: app.container.querySelector("[data-chat-column]")!,
    open: async (target: FakeThread) => {
      await act(() => router.navigate({ to: pathOf(target) }));
      await expect.element(page.getByText(`${target.id}: question 0`).first()).toBeVisible();
    },
    [Symbol.asyncDispose]: () => app[Symbol.asyncDispose](),
  };
}

const REQUEST_CARD = "[data-composer-banner-surface]";
const toggleSidebar = () => page.getByRole("button", { name: "Toggle sidebar" }).click();

it("opens another conversation with its request and its answer in place", async () => {
  const { thread: waiting, live } = threadAwaitingApproval("waits", ["vp test export"]);
  const finished = threadWithHistory("finished", 2);
  using _environment = installFakeEnvironment([waiting, finished]);
  await using app = await openThread(waiting);
  await act(() => pushThreadShell(waiting, { status: "running", activeRunId: live.id }));
  await expect.element(page.getByText("Run this command?")).toBeVisible();
  await app.open(finished);

  using motion = watchMotion();
  await app.open(waiting);
  expect(app.column.querySelector(REQUEST_CARD)!.getAnimations()).toEqual([]);
  await expect.element(page.getByText("Needs approval").first()).toBeVisible();
  await app.open(finished);
  await expect.element(page.getByText("Needs approval")).not.toBeInTheDocument();
  // A later motion starts once any of the switch's own have.
  await toggleSidebar();
  await vi.waitFor(() => expect(motion.moved("[data-chat-composer-stack]")).toBe(true));
  expect(motion.moved(REQUEST_CARD)).toBe(false);
  expect(motion.moved(":has(> .messages-timeline-row-frame)")).toBe(false);
});

it("fades a request in without ending the sidebar's motion", async () => {
  const { thread: waiting } = threadAwaitingApproval("asks", ["vp test export"]);
  using _environment = installFakeEnvironment([{ ...waiting, runtimeRequests: [] }]);
  await using app = await openThread(waiting);
  using motion = watchMotion();
  await toggleSidebar();
  const title = app.column.querySelector("[data-chat-title]")!;
  await vi.waitFor(() => expect(title.getAnimations()).toHaveLength(1));
  const [glide] = title.getAnimations();
  await act(() => pushThreadSnapshot(waiting));
  await expect.element(page.getByText("Run this command?")).toBeVisible();
  await vi.waitFor(() => expect(motion.moved(REQUEST_CARD)).toBe(true));
  // A cancelled motion is idle.
  expect(glide!.playState).not.toBe("idle");
});

it("moves the composer for the first terminal, whose code is still to load", async () => {
  const thread = threadWithHistory("first-terminal", 1);
  using _environment = installFakeEnvironment([thread]);
  await using _app = await openThread(thread);
  using motion = watchMotion();
  await page.getByRole("button", { name: "Toggle terminal" }).click();
  await vi.waitFor(() => expect(motion.moved("[data-chat-composer-overlay]")).toBe(true));
});

it("shows the count beside a closed sidebar once the sidebar has carried its own out", async () => {
  const { thread: waiting, requests } = threadAwaitingApproval("counted", ["vp test export"]);
  using _environment = installFakeEnvironment([waiting]);
  await using _app = await openThread(waiting);
  await act(() =>
    pushThreadShell(waiting, {
      pendingRuntimeRequest: { id: requests[0]!, kind: "command", createdAt: at(2) },
    }),
  );
  await expect.element(page.getByTestId("waiting-count")).toBeVisible();
  await toggleSidebar();
  const beside = () =>
    document.querySelector("[data-sidebar-control] [data-testid=waiting-count]")!.parentElement!;
  expect(getComputedStyle(beside()).opacity).toBe("0");
  await vi.waitFor(() => expect(getComputedStyle(beside()).opacity).toBe("1"));
});

it.each([
  { name: "by default", settings: {}, reducedMotion: false, moves: true },
  {
    name: "at zero",
    settings: { panelAnimationDurationMs: 0 },
    reducedMotion: false,
    moves: false,
  },
  { name: "with reduced motion", settings: {}, reducedMotion: true, moves: false },
])(
  "the sidebar gives its width to the conversation in one step $name",
  async ({ settings, reducedMotion, moves }) => {
    // The case before left the sidebar closed.
    localStorage.clear();
    const thread = threadWithHistory("sidebar-glide", 1);
    using _environment = installFakeEnvironment([thread]);
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      ...settings,
      onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
    });
    await page.viewport(1200, 800);
    await using _media = await emulateReducedMotion(reducedMotion);
    const router = getRouter(
      createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${thread.id}`] }),
    );
    await router.load();
    await using app = await render(<AppRoot router={router} />, {
      // AppRoot brings its own router.
      router: false,
    });
    await expect.element(page.getByText("sidebar-glide: question 0").first()).toBeVisible();

    const column = app.container.querySelector("[data-chat-column]")!;
    const widths: number[] = [];
    const sizes = new ResizeObserver(() => widths.push(column.getBoundingClientRect().width));
    sizes.observe(column);
    using motion = watchMotion();
    const wide = window.innerWidth;
    expect(column.getBoundingClientRect().width).toBeLessThan(wide);
    await page.getByRole("button", { name: "Toggle sidebar" }).click();

    await vi.waitFor(() => expect(widths.at(-1)).toBe(wide));
    sizes.disconnect();
    expect(widths).toHaveLength(2);
    expect(motion.moved("[data-chat-composer-stack]")).toBe(moves);
  },
);

it("the first message takes the text over from the composer, which keeps the focus", async () => {
  using _environment = installFakeEnvironment([]);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const draftId = DraftId.make("draft-first-message");
  useComposerDraftStore
    .getState()
    .setProjectDraftThreadId(scopeProjectRef(ENVIRONMENT_ID, PROJECT_ID), draftId, {
      threadId: ThreadId.make("thread-first-message"),
    });
  const launch = vi.fn(() => Effect.never);
  using _launch = answerRpc(ORCHESTRATION_V2_WS_METHODS.launchThread, launch);
  const router = getRouter(createMemoryHistory({ initialEntries: [`/draft/${draftId}`] }));
  await router.load();
  await using app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  const editor = page.getByTestId("composer-editor");
  await expect.element(editor).toBeVisible();
  // The send needs the project, which arrives with the shell snapshot.
  await expect.element(page.getByText("render", { exact: true }).first()).toBeVisible();
  await userEvent.click(editor);
  await cdp().send("Input.insertText", { text: "Say this once" });

  // Where the text stands after every change to the page: in the composer or in the conversation.
  const places = new Set<string>();
  const seen = new MutationObserver(() => {
    const typed = editor.element().textContent?.includes("Say this once") ?? false;
    const sent = app.container.querySelector("[data-timeline-row-id]") !== null;
    places.add(typed ? (sent ? "both" : "composer") : sent ? "conversation" : "nowhere");
  });
  seen.observe(app.container, { subtree: true, childList: true, characterData: true });
  using motion = watchMotion();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(launch).toHaveBeenCalledOnce());
  await expect.element(page.getByTestId("composer-editor")).not.toHaveTextContent("Say this once");
  seen.disconnect();

  expect([...places].filter((place) => place === "both" || place === "nowhere")).toEqual([]);
  expect(motion.moved("[data-chat-composer-overlay]")).toBe(true);
  expect(editor.element().contains(document.activeElement)).toBe(true);
});
