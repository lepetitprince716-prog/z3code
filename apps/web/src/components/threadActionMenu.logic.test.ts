import { describe, expect, it } from "vite-plus/test";

import { buildThreadActionMenuItems, type ThreadActionMenuState } from "./threadActionMenu.logic";

const baseState: ThreadActionMenuState = {
  canOperate: true,
  branch: null,
  projectFilter: null,
  isPinned: false,
  isSettled: false,
  autoSettleEnabled: true,
  isSnoozed: false,
  canSnoozeNow: true,
  isRegeneratingTitle: false,
  isRunning: false,
  hasCompletedRun: true,
  supports: {
    settlement: true,
    autoSettleOptOut: true,
    snooze: true,
    pinning: true,
    titleRegeneration: true,
  },
  snoozePresets: [
    { id: "hour", label: "In 1 hour", whenLabel: "3:00 PM", snoozedUntil: "2026-08-07T15:00:00Z" },
  ],
};

describe("buildThreadActionMenuItems", () => {
  it.each([false, true])(
    "disables both lifecycle directions without permission (reversed: %s)",
    (reversed) => {
      const items = buildThreadActionMenuItems({
        ...baseState,
        canOperate: false,
        isPinned: reversed,
        isSettled: reversed,
        isSnoozed: reversed,
      });
      const flat = items.flatMap((item) => (item.id === "more" ? (item.children ?? []) : [item]));
      expect(flat.filter((item) => item.disabled).map((item) => item.id)).toEqual([
        "rename",
        ...(reversed ? ["unpin", "unsettle", "unsnooze"] : ["pin", "settle", "snooze"]),
        "archive",
        "regenerate-title",
        "auto-settle",
        "delete",
      ]);
      expect(items.find((item) => item.id === "more")?.disabled).toBeUndefined();
      expect(
        items.find((item) => item.id === "snooze")?.children?.every((child) => child.disabled) ??
          true,
      ).toBe(true);
    },
  );

  it("disables archive, moving and turning into a project while the thread is running", () => {
    const items = buildThreadActionMenuItems({
      ...baseState,
      isRunning: true,
      canTurnIntoProject: true,
    });
    expect(items.find((item) => item.id === "archive")?.disabled).toBe(true);
    const more = items.find((item) => item.id === "more")?.children;
    expect(more?.find((item) => item.id === "turn-into-project")?.disabled).toBe(true);
  });

  it("offers to discard what was typed and not sent, on any connection", () => {
    const items = buildThreadActionMenuItems({
      ...baseState,
      canOperate: false,
      hasUnsentDraft: true,
    });
    const discard = items.find((item) => item.id === "discard-draft");
    expect(discard).toMatchObject({ label: "Discard draft" });
    expect(discard?.disabled).toBeUndefined();
  });

  it("leads with the everyday actions and keeps the rest one step away", () => {
    const items = buildThreadActionMenuItems(baseState);
    expect(items.map((item) => item.id)).toEqual([
      "rename",
      "pin",
      "settle",
      "snooze",
      "archive",
      "more",
    ]);
    expect(items.at(-1)?.children?.at(-1)).toMatchObject({ id: "delete", separatorBefore: true });
  });
});
