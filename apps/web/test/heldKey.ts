import { cdp } from "vite-plus/test/browser";

/** What the keyboard sends while Enter stays down after its first press; `modifiers` as in CDP. */
export async function repeatEnter(modifiers = 0): Promise<void> {
  for (let press = 0; press < 3; press++) {
    await cdp().send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: "Enter",
      code: "Enter",
      windowsVirtualKeyCode: 13,
      ...(modifiers === 0 ? { text: "\r" } : {}),
      autoRepeat: true,
      modifiers,
    });
  }
}

export const releaseEnter = () =>
  cdp().send("Input.dispatchKeyEvent", {
    type: "keyUp",
    key: "Enter",
    code: "Enter",
    windowsVirtualKeyCode: 13,
  });

export const CONTROL = 2;
