import { expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import "~/index.css";
import { render, stubGlobal } from "../../../test/render";
import { OpenSourceLicensesPanel } from "./OpenSourceLicenses";

it("keeps a long package name readable beside the source link on a phone", async () => {
  const { innerWidth, innerHeight } = window;
  await using _viewport = {
    [Symbol.asyncDispose]: () => page.viewport(innerWidth, innerHeight),
  };
  await page.viewport(390, 844);
  const name = "@example/keyboard-navigation-utilities";
  const entry = {
    bundles: ["web"],
    kind: "package",
    license: "MIT",
    name,
    noticeText: "Package license",
    sourceUrl: "https://example.test",
    version: "1.2.3",
  };
  using _fetch = stubGlobal("fetch", () =>
    Promise.resolve(Response.json({ schemaVersion: 1, entries: [entry] })),
  );
  await using screen = await render(
    <div className="flex w-80 flex-col">
      <OpenSourceLicensesPanel />
    </div>,
  );
  const label = screen.getByText(name, { exact: true });
  await expect.element(label).toBeVisible();
  const text = label.element();
  expect(text.scrollWidth).toBeLessThanOrEqual(text.clientWidth);
  const source = screen.getByRole("link", { name: `View project source for ${name}` }).element();
  expect(text.getBoundingClientRect().right).toBeLessThanOrEqual(
    source.getBoundingClientRect().left,
  );
  await label.click();
  await expect.element(screen.getByText(entry.noticeText)).toBeVisible();
});
