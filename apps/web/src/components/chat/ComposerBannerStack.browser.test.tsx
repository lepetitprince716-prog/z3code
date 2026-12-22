import "~/index.css";

import { expect, it, vi } from "vite-plus/test";

import { render } from "../../../test/render";
import { ComposerBannerStack, type ComposerBannerStackItem } from "./ComposerBannerStack";

const notice = (
  id: string,
  variant: ComposerBannerStackItem["variant"],
  fields: Partial<ComposerBannerStackItem> = {},
): ComposerBannerStackItem => ({ id, variant, icon: null, title: id, ...fields });

it("shows the most urgent notice and folds the others behind a count", async () => {
  const onDismiss = vi.fn();
  const items = [
    notice("Weekly limit at 92%", "warning"),
    notice("The turn failed", "error", { onDismiss }),
    notice("Reconnecting", "warning", { group: "environment" }),
  ];
  await using screen = await render(<ComposerBannerStack items={items} />);
  await expect.element(screen.getByText("Reconnecting")).toBeVisible();
  await expect.element(screen.getByText("The turn failed")).not.toBeInTheDocument();

  const more = screen.getByRole("button", { name: "2 more notices" });
  await expect.element(more).toHaveAttribute("aria-expanded", "false");
  await more.click();
  expect(
    screen
      .getByRole("alert")
      .elements()
      .map((alert) => alert.textContent),
  ).toEqual(["ReconnectingShow less", "The turn failed", "Weekly limit at 92%"]);
  await screen.getByRole("button", { name: "Dismiss warning" }).click();
  expect(onDismiss).toHaveBeenCalledOnce();

  await screen.getByRole("button", { name: "Show less" }).click();
  await expect.element(screen.getByText("The turn failed")).not.toBeInTheDocument();
  await screen.rerender(<ComposerBannerStack items={items.slice(1, 2)} />);
  await expect.element(screen.getByText("The turn failed")).toBeVisible();
  await expect.element(screen.getByRole("button", { name: /more/ })).not.toBeInTheDocument();
});
