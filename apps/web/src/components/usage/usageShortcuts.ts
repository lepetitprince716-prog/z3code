import { msg } from "gt-react";
import type { KeybindingCommand, ResolvedKeybindingsConfig } from "@t3tools/contracts";
import { resolveShortcutCommand, type ShortcutEventLike } from "../../keybindings";

export type UsageMetric = "turns" | "tokens" | "cost";
/** The figures of the page and, last, its limits, which the shortcut scrolls to. */
export const METRIC_OPTIONS = [
  { value: "turns", command: "usage.turns" },
  { value: "cost", command: "usage.cost" },
  { value: "tokens", command: "usage.tokens" },
  { value: "limits", command: "usage.limits" },
] as const satisfies readonly { value: UsageMetric | "limits"; command: KeybindingCommand }[];

export const WINDOW_OPTIONS = [
  { days: 1, label: msg("24 hours"), command: "usage.period.day" },
  { days: 7, label: msg("7 days"), command: "usage.period.week" },
  { days: 30, label: msg("30 days"), command: "usage.period.month" },
  { days: 90, label: msg("90 days"), command: "usage.period.quarter" },
] as const;

export function resolveUsageShortcut(
  event: ShortcutEventLike & { target: EventTarget | null },
  keybindings: ResolvedKeybindingsConfig,
) {
  const target = event.target;
  if (
    target instanceof HTMLElement &&
    (target.tagName === "INPUT" ||
      target.tagName === "TEXTAREA" ||
      target.tagName === "SELECT" ||
      target.isContentEditable ||
      target.closest(
        '[role="dialog"]:not([data-app-modal]), [aria-modal="true"]:not([data-app-modal]), [data-slot$="popup"]:not([data-app-modal])',
      ))
  ) {
    return null;
  }

  return resolveShortcutCommand(event, keybindings, {
    context: { usagePageOpen: true },
  });
}
