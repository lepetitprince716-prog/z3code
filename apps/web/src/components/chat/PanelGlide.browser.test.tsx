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
  installFakeEnvironment,
  threadWithHistory,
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

/** Records the elements that start a motion, until disposed. */
function watchMotion() {
  const animate = vi.spyOn(Element.prototype, "animate");
  const moved = (selector: string) =>
    animate.mock.contexts.some((element) => (element as Element).matches(selector));
  return { moved, [Symbol.dispose]: () => animate.mockRestore() };
}

async function emulateReducedMotion(reduce: boolean): Promise<AsyncDisposable> {
  const emulate = async (value: string) => {
    await cdp().send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value }],
    });
  };
  if (reduce) await emulate("reduce");
  return { [Symbol.asyncDispose]: () => emulate("") };
}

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
