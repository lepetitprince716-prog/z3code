import { createMemoryHistory } from "@tanstack/react-router";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { AppRoot } from "~/AppRoot";
// The routes load these lazily, and their first transform outlasts a test.
import "~/components/ChatView";
import "~/components/settings/AppearanceSettingsPanel";
import { startMainAppLocationTracking } from "~/components/sidebar/mainAppLocation";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import {
  ENVIRONMENT_ID,
  installFakeEnvironment,
  pushThreadSnapshot,
  threadWithHistory,
  type FakeDriver,
  type FakeThread,
} from "../../test/fakeEnvironment";
import { emulateReducedMotion } from "../../test/reducedMotion";
import { render } from "../../test/render";

// The socket is the only fake layer.
vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

const first = threadWithHistory("nav-first", 1);
const second = threadWithHistory("nav-second", 1);
const path = (thread: FakeThread) => `/${ENVIRONMENT_ID}/${thread.id}`;

async function openApp(options: {
  width: number;
  at: string;
  threads?: FakeThread[];
  withoutProjects?: boolean;
}) {
  await using stack = new AsyncDisposableStack();
  stack.use(
    installFakeEnvironment(options.threads ?? [first, second], {
      acceptCommands: true,
      ...(options.withoutProjects ? { withoutProjects: true } : {}),
    }),
  );
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    panelAnimationDurationMs: 400,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  await page.viewport(options.width, 800);
  const router = getRouter(createMemoryHistory({ initialEntries: [options.at] }));
  await router.load();
  // As the app does when it starts.
  stack.defer(startMainAppLocationTracking(router));
  // AppRoot owns the application router.
  stack.use(await render(<AppRoot router={router} />, { router: false }));
  return { app: stack.move(), router };
}

const row = (thread: FakeThread) =>
  page.getByTestId("sidebar-row-card").filter({ hasText: thread.title });
const list = () =>
  document.querySelector<HTMLElement>('[data-slot="sidebar"][data-mobile="true"]')!;
const slides = () => list().getAnimations().length > 0;
/** Until the list has left the window, going back would find it still there and nothing would slide. */
const listLeaves = () => vi.waitFor(() => expect(list().checkVisibility()).toBe(false));
/** Whether the list starts to slide while `shown` holds, and where its edge is once it no longer does. */
function watchSlide(shown: () => boolean) {
  const seen: { startedOver: boolean[]; leftAt: number | null } = { startedOver: [], leftAt: null };
  const started = ({ target }: TransitionEvent) => {
    if (target === list()) seen.startedOver.push(shown());
  };
  document.addEventListener("transitionstart", started);
  const observer = new MutationObserver(() => {
    if (seen.leftAt === null && !shown()) seen.leftAt = list().getBoundingClientRect().left;
  });
  observer.observe(document.body, { childList: true, subtree: true });
  return {
    seen,
    [Symbol.dispose]: () => {
      document.removeEventListener("transitionstart", started);
      observer.disconnect();
    },
  };
}
const showsFirst = () => document.body.textContent.includes(`Answer 0 for ${first.id}`);

it("slides the list over the conversation a phone goes back from", async () => {
  const { app, router } = await openApp({ width: 390, at: "/" });
  await using _app = app;
  await row(first).click();
  await expect.element(page.getByText(`Answer 0 for ${first.id}.`)).toBeVisible();
  await listLeaves();

  using slide = watchSlide(showsFirst);
  router.history.back();
  await vi.waitFor(() => expect(showsFirst()).toBe(false));
  expect(new Set(slide.seen.startedOver)).toEqual(new Set([true]));
  expect(slide.seen.leftAt).toBe(0);
  expect(list().getBoundingClientRect().left).toBe(0);
});

it("shows the list at once with reduced motion", async () => {
  await using _motion = await emulateReducedMotion(true);
  const { app, router } = await openApp({ width: 390, at: "/" });
  await using _app = app;
  await row(first).click();
  await expect.element(page.getByText(`Answer 0 for ${first.id}.`)).toBeVisible();
  router.history.back();
  await vi.waitFor(() => expect(list().checkVisibility()).toBe(true));
  expect(slides()).toBe(false);
  expect(list().getBoundingClientRect().left).toBe(0);
  await vi.waitFor(() => expect(showsFirst()).toBe(false));
});

it.each([
  { name: "Back", leave: () => window.dispatchEvent(new Event("test-back")) },
  { name: "Escape", leave: () => userEvent.keyboard("{Escape}") },
  {
    name: "the close button",
    leave: () => page.getByRole("button", { name: "Close", exact: true }).click(),
  },
])("slides the list over Settings on a phone after $name", async ({ leave }) => {
  const { app, router } = await openApp({ width: 390, at: "/" });
  await using _app = app;
  const back = () => router.history.back();
  window.addEventListener("test-back", back);
  using _back = { [Symbol.dispose]: () => window.removeEventListener("test-back", back) };
  await expect.element(row(first)).toBeVisible();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const settings = () => document.querySelector<HTMLElement>("[data-app-modal]");
  await vi.waitFor(() => expect(settings()?.checkVisibility()).toBe(true));
  await listLeaves();

  using slide = watchSlide(() => settings() !== null);
  await leave();
  await vi.waitFor(() => expect(settings()).toBeNull());
  expect(new Set(slide.seen.startedOver)).toEqual(new Set([true]));
  expect(slide.seen.leftAt).toBe(0);
  await expect.element(row(first)).toBeVisible();
});

it("says that an address leads to no thread, with a way back to the list", async () => {
  const gone: FakeThread = { ...threadWithHistory("nav-gone", 1), deleted: true };
  const { app, router } = await openApp({
    width: 390,
    at: path(gone),
    threads: [first, second, gone],
  });
  await using _app = app;
  await expect.element(page.getByRole("heading", { name: "Thread not found" })).toBeVisible();
  expect(router.state.location.pathname).toBe(path(gone));
  await page.getByRole("link", { name: "Go home" }).click();
  await expect.element(row(first)).toBeVisible();
});

it("leads away from a thread deleted elsewhere, with one notice", async () => {
  const { app, router } = await openApp({ width: 1280, at: path(first) });
  await using _app = app;
  await expect.element(page.getByText(`Answer 0 for ${first.id}.`)).toBeVisible();
  const deleted: FakeThread = { ...first, deleted: true };
  pushThreadSnapshot(deleted);
  using _environment = installFakeEnvironment([deleted, second], { acceptCommands: true });
  await vi.waitFor(() => expect(router.state.location.pathname).not.toBe(path(first)));
  const notice = page.getByText(`“${first.title}” was deleted`);
  await expect.element(notice).toBeVisible();
  expect(notice.elements()).toHaveLength(1);
});

it("does not call a thread missing while it loads", async () => {
  const { app } = await openApp({ width: 1280, at: `/${ENVIRONMENT_ID}/nav-unknown` });
  await using _app = app;
  await expect.element(row(first)).toBeVisible();
  expect(page.getByText("Thread not found").elements()).toHaveLength(0);
});

it("marks the row whose menu is open", async () => {
  const { app } = await openApp({ width: 1280, at: path(first) });
  await using _app = app;
  await expect.element(row(second)).toBeVisible();
  const fill = (thread: FakeThread) => getComputedStyle(row(thread).element()).backgroundColor;
  await row(second).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Rename thread" }).hover();
  await vi.waitFor(() => expect(fill(second)).toBe(fill(first)));
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(fill(second)).not.toBe(fill(first)));
});

it.each([1280, 390])("has one place to add the first project at %i px", async (width) => {
  const { app } = await openApp({ width, at: "/", threads: [], withoutProjects: true });
  await using _app = app;
  const buttons = () =>
    page
      .getByRole("button", { name: "Add project", exact: true })
      .elements()
      .filter((button) => button.textContent !== "" && button.checkVisibility());
  await vi.waitFor(() => expect(buttons()).toHaveLength(1));
  const { x, y, width: across, height } = buttons()[0]!.getBoundingClientRect();
  expect(buttons()[0]!.contains(document.elementFromPoint(x + across / 2, y + height / 2))).toBe(
    true,
  );
});
