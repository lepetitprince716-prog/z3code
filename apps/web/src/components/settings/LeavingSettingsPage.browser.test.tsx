import { createMemoryHistory } from "@tanstack/react-router";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";
import { AppRoot } from "~/AppRoot";
// The routes load these lazily, and their first transform outlasts a test.
import "~/components/ChatView";
import "./AppearanceSettingsPanel";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import { installFakeEnvironment, type FakeDriver } from "../../../test/fakeEnvironment";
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

const scroller = (root: Element) =>
  Array.from(root.querySelectorAll("*")).find((element) => element.scrollTop > 0);

it.each([
  { name: "slides", panelAnimationDurationMs: 400 as const, slides: true },
  { name: "changes at once at zero", panelAnimationDurationMs: 0 as const, slides: false },
])(
  "between the settings list and a page a phone $name",
  async ({ panelAnimationDurationMs, slides }) => {
    using _environment = installFakeEnvironment([]);
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      panelAnimationDurationMs,
      onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
    });
    await page.viewport(390, 700);
    const router = getRouter(createMemoryHistory({ initialEntries: ["/settings"] }));
    await router.load();
    await using _app = await render(<AppRoot router={router} />, { router: false });
    const row = page.getByRole("button", { name: "Appearance", exact: true });
    await expect.element(row).toBeVisible();
    const list = document.querySelector<HTMLElement>("[data-workspace-area=settings-nav]")!;
    const pages = () => document.querySelectorAll("[data-workspace-area=settings]");
    expect(list.getAnimations()).toEqual([]);

    await row.click();
    await expect.element(page.getByRole("heading", { name: "Appearance" })).toBeInTheDocument();
    expect(list.getAnimations().length > 0).toBe(slides);
    await vi.waitFor(() => expect(getComputedStyle(list).display).toBe("none"));

    await vi.waitFor(() => {
      pages()[0]!
        .querySelectorAll("*")
        .forEach((element) => (element.scrollTop = 120));
      expect(scroller(pages()[0]!)?.scrollTop).toBe(120);
    });
    await page.getByRole("button", { name: "Back" }).click();
    await vi.waitFor(() => expect(getComputedStyle(list).display).toBe("flex"));
    // The page stays under the list, as it was left, until the list covers it.
    expect(pages()).toHaveLength(slides ? 2 : 1);
    if (slides) {
      expect(list.getAnimations().length).toBeGreaterThan(0);
      expect(pages()[1]!.matches("[inert][aria-hidden=true]")).toBe(true);
      expect(scroller(pages()[1]!)?.scrollTop).toBe(120);

      await row.click();
      await vi.waitFor(() => expect(getComputedStyle(list).display).toBe("none"));
      expect(pages()).toHaveLength(1);
      await page.getByRole("button", { name: "Back" }).click();
      await vi.waitFor(() => expect(pages()).toHaveLength(2));
    }
    await vi.waitFor(() => expect(pages()).toHaveLength(1));
  },
);
