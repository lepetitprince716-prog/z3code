import * as ThreadUndo from "@t3tools/client-runtime/state/thread-undo";
import { expect, it, vi } from "vite-plus/test";

import "~/index.css";

import { emulatePhone } from "../../../test/phone";
import { act, render } from "../../../test/render";
import { showThreadUndoNotice } from "../../hooks/showThreadUndoNotice";
import { SidebarThreadUndoNotice } from "./SidebarThreadUndoNotice";

vi.mock(import("../../state/server"), async (original) => {
  const { Atom } = await import("effect/reactivity");
  const { DEFAULT_RESOLVED_KEYBINDINGS } = await import("@t3tools/shared/keybindings");
  return {
    ...(await original()),
    primaryServerKeybindingsAtom: Atom.make(DEFAULT_RESOLVED_KEYBINDINGS),
  };
});

async function settle(locale: string) {
  using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("Linux x86_64");
  const undo = vi.fn(async () => ({ _tag: "Success", value: undefined }) as never);
  const screen = await render(
    <ul className="flex" style={{ width: 240 }}>
      <SidebarThreadUndoNotice />
    </ul>,
    { router: false, locale },
  );
  await act(() =>
    showThreadUndoNotice({
      action: "Settled",
      claim: ThreadUndo.begin("settle", "env/thread"),
      undo,
      failureTitle: "",
    }),
  );
  return { screen, undo };
}

/** The notice as it reads on screen, where the button comes after the words. */
const sentence = (container: HTMLElement) => {
  const [button, words] = container.querySelector("li > div")!.children;
  return `${words!.textContent}${button!.textContent}`;
};

it.each([
  { locale: "en", reads: "Settled, Ctrl+Z to undo" },
  { locale: "zh", reads: "已搞定，按 Ctrl+Z 撤销" },
])("reads as one sentence with a keyboard: $reads", async ({ locale, reads }) => {
  const { screen, undo } = await settle(locale);
  await using _screen = screen;
  expect(sentence(screen.container)).toBe(reads);
  const [button, words] = screen.container.querySelector("li > div")!.children;
  const { right } = words!.getBoundingClientRect();
  expect(Math.abs(button!.getBoundingClientRect().left - right)).toBeLessThan(1);
  await screen.getByRole("button").click();
  expect(undo).toHaveBeenCalledOnce();
});

it("offers a button a finger can hit on touch, and names no key", async () => {
  using _phone = emulatePhone();
  const { screen, undo } = await settle("zh");
  await using _screen = screen;
  expect(screen.container.textContent).toBe("已搞定撤销");
  const button = screen.getByRole("button", { name: "撤销" });
  expect(button.element().getBoundingClientRect().height).toBeGreaterThanOrEqual(40);
  await button.click();
  expect(undo).toHaveBeenCalledOnce();
});
