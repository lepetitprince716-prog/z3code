import { describe, expect, it } from "vite-plus/test";

import { resolveExternalWebLinkHref, showExternalLinkContextMenu } from "./externalLinkContextMenu";

describe("external chat link context menu", () => {
  it.each([
    [
      "https://example.com/docs?topic=security#links",
      "https://example.com/docs?topic=security#links",
    ],
  ])("resolves the safe external web-link href for %s as %s", (href, expected) => {
    expect(resolveExternalWebLinkHref(href)).toBe(expected);
  });

  it.each([
    "javascript:alert(document.domain)",
    " \nJaVaScRiPt:alert(document.domain)",
    "/relative/path",
  ])("rejects unsafe external web-link href %s", (href) => {
    expect(resolveExternalWebLinkHref(href)).toBeNull();
  });
});

describe("opening a chat link in ego lite", () => {
  const show = async (
    openInEgoLite: ((href: string) => Promise<void>) | undefined,
    choose: "open-external" | "open-in-ego-lite" | null,
  ) => {
    const calls: Array<string> = [];
    let offered: ReadonlyArray<string> = [];
    await showExternalLinkContextMenu({
      href: "https://example.com/docs",
      position: { x: 0, y: 0 },
      showContextMenu: async (items) => {
        offered = items.map((item) => item.id);
        return choose;
      },
      openExternal: async (href) => void calls.push(`external ${href}`),
      openInEgoLite,
      copyLink: async (href) => void calls.push(`copy ${href}`),
      reportFailure: (operation) => void calls.push(`failed ${operation}`),
    });
    return { calls, offered };
  };

  it("offers ego lite only when the thread's machine can open it here", async () => {
    expect((await show(undefined, null)).offered).toEqual(["open-external", "copy-link"]);
    expect((await show(async () => {}, null)).offered).toEqual([
      "open-external",
      "open-in-ego-lite",
      "copy-link",
    ]);
  });

  it("opens the link in ego lite only when the user picks that item", async () => {
    const opened: Array<string> = [];
    const openInEgoLite = async (href: string) => void opened.push(href);
    expect((await show(openInEgoLite, null)).calls).toEqual([]);
    expect((await show(openInEgoLite, "open-external")).calls).toEqual([
      "external https://example.com/docs",
    ]);
    expect(opened).toEqual([]);
    await show(openInEgoLite, "open-in-ego-lite");
    expect(opened).toEqual(["https://example.com/docs"]);
    const failing = await show(() => Promise.reject(new Error("unreachable")), "open-in-ego-lite");
    expect(failing.calls).toEqual(["failed open-link-in-ego-lite"]);
  });
});
