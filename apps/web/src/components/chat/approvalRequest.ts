import type { ResolvedKeybindingsConfig } from "@t3tools/contracts";
import { msg, type Msg } from "gt-react";

import type { MessageResolver } from "~/i18n/messages";
import { shortcutLabelForCommand } from "~/keybindings";
import type { PendingApproval } from "../../session-logic";

/** A key or a press meant for something else can land just as a request opens. */
export const APPROVAL_KEY_GUARD_MS = 500;

const ANSWER_CONTEXT = { composerFocus: true, approvalPending: true, composerEmpty: true };

/** The keys that answer the open request of a conversation, as its buttons show them. */
export const approvalKeyHints = (keybindings: ResolvedKeybindingsConfig) => ({
  accept: shortcutLabelForCommand(keybindings, "approval.accept", { context: ANSWER_CONTEXT }),
  decline: shortcutLabelForCommand(keybindings, "approval.decline", { context: ANSWER_CONTEXT }),
});

export const APPROVAL_COPY = {
  command: {
    title: msg("Run this command?"),
    label: msg("Command approval"),
    detailLabel: msg({ context: "noun, shell command awaiting approval" })`Command`,
  },
  "file-change": {
    title: msg("Change these files?"),
    label: msg("File change approval"),
    detailLabel: msg("File change"),
  },
  "file-read": {
    title: msg("Read this file?"),
    label: msg("File read approval"),
    detailLabel: msg("File to read"),
  },
  permission: {
    title: msg("Allow this?"),
    label: msg("App permission approval"),
    detailLabel: msg("Permission request"),
  },
  "mcp-elicitation": {
    title: msg("Allow access to this app?"),
    label: msg("App access approval"),
    detailLabel: msg("App access request"),
  },
} satisfies Record<
  PendingApproval["requestKind"],
  { title: string; label: string; detailLabel: string | Msg }
>;

/** Paths in the working folder read shorter without it. */
function withoutFolder(text: string, cwd: string | null) {
  if (cwd === null) return text;
  return text
    .split("\n")
    .map((line) => (line.startsWith(`${cwd}/`) ? line.slice(cwd.length + 1) : line))
    .join("\n");
}

/** What the request asks to do, or its name when the agent said nothing. */
export function approvalDetail(
  approval: Pick<PendingApproval, "requestKind" | "detail">,
  cwd: string | null,
  resolve: MessageResolver,
): string {
  const file = approval.requestKind === "file-change" || approval.requestKind === "file-read";
  return withoutFolder(
    approval.detail || resolve(APPROVAL_COPY[approval.requestKind].label),
    file ? cwd : null,
  );
}
