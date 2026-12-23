import { redirect, useLocation } from "@tanstack/react-router";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { render } from "../../test/render";
import { useCommitOnBlur } from "../hooks/useCommitOnBlur";
import { AppRouteModal } from "./AppRouteModal";

function CommitOnBlurField({ onCommit }: { onCommit: (next: string) => void }) {
  return <input aria-label="Instructions" {...useCommitOnBlur("", onCommit)} />;
}

/** As in the app, the window is there for as long as the address is a settings page. */
function SettingsRoute({ onCommit }: { onCommit: (next: string) => void }) {
  const pathname = useLocation({ select: (location) => location.pathname });
  return pathname.startsWith("/settings") ? (
    <AppRouteModal label="Settings">
      <CommitOnBlurField onCommit={onCommit} />
    </AppRouteModal>
  ) : null;
}

describe("AppRouteModal", () => {
  it("gives a changed field back on the first Esc and closes on the second", async () => {
    const onCommit = vi.fn();
    await using _screen = await render(<SettingsRoute onCommit={onCommit} />, {
      router: "/settings/general",
    });
    const settings = page.getByRole("dialog", { name: "Settings" });

    await page.getByRole("textbox", { name: "Instructions" }).fill("Keep titles short");
    await userEvent.keyboard("{Escape}");
    await expect.element(page.getByRole("textbox", { name: "Instructions" })).toHaveValue("");
    await expect.element(settings).toHaveAttribute("data-open");

    await userEvent.keyboard("{Escape}");
    await expect.element(settings).not.toBeInTheDocument();
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("lets a focused field save itself when Esc closes the window around it", async () => {
    const onBlur = vi.fn();
    await using _screen = await render(
      <AppRouteModal label="Settings">
        <input aria-label="Instructions" onBlur={onBlur} />
      </AppRouteModal>,
      { router: "/settings/general" },
    );

    await page.getByRole("textbox", { name: "Instructions" }).fill("Keep titles short");
    await userEvent.keyboard("{Escape}");

    expect(onBlur).toHaveBeenCalledOnce();
  });

  // regression: #42075. Navigation: Back (mod+[) leaves the Settings route without closing the dialog.
  it("commits a focused field when the route goes back", async () => {
    const onCommit = vi.fn();
    await using screen = await render(<SettingsRoute onCommit={onCommit} />, { router: "/" });
    // The app redirects /settings, and the router skips onBeforeNavigate after a redirect.
    screen.router!.routeTree.update({
      beforeLoad: ({ location }: { location: { pathname: string } }) => {
        if (location.pathname === "/settings") throw redirect({ to: "/settings/general" });
      },
    });
    await screen.router!.navigate({ to: "/settings" });

    await page.getByRole("textbox", { name: "Instructions" }).fill("Keep titles short");
    screen.router!.history.back();

    await expect.element(page.getByRole("dialog", { name: "Settings" })).not.toBeInTheDocument();
    expect(onCommit).toHaveBeenCalledWith("Keep titles short");
  });
});
