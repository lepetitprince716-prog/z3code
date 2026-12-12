import {
  handoffIsDone,
  type HandoffChange,
  type ThreadId,
  type WorkstationHandoff,
} from "@t3tools/contracts";

/** Returning the original record makes a replay a no-op, including after a restart. */
export function applyHandoffChange(
  threadId: ThreadId,
  previous: WorkstationHandoff | undefined,
  change: HandoffChange,
): WorkstationHandoff | string {
  if ("card" in change) {
    const { card, action } = change;
    if (previous && previous.direction !== "draft") return previous;
    if (action === "receive") {
      if (previous) return "A draft already uses this card id.";
      return { card, direction: "incoming", targetThreadId: threadId, updates: [] };
    }
    if (card.from.threadId !== threadId) return "The sending thread does not own this card.";
    return { card, direction: action === "draft" ? "draft" : "outgoing", updates: [] };
  }
  if (!previous) return "No such handoff in this thread.";
  if (change.action === "discard") {
    if (previous.direction === "discarded") return previous;
    if (previous.direction !== "draft") return "Only an unsent card can be discarded.";
    return { ...previous, direction: "discarded" };
  }
  if (change.action === "started") {
    if (previous.direction !== "outgoing") return "The card has not been sent.";
    if (previous.targetThreadId === change.threadId) return previous;
    if (previous.targetThreadId !== undefined) return "The card already has a target thread.";
    return { ...previous, targetThreadId: change.threadId };
  }
  const { update } = change;
  if (
    update.author.environmentId !== previous.card.to.environmentId ||
    update.author.threadId !== previous.targetThreadId
  )
    return "Only the receiving thread can update this card.";
  if (update.revision <= previous.updates.length) return previous;
  if (handoffIsDone(previous)) return "The handoff has ended.";
  if (update.revision !== previous.updates.length + 1) return "Missing an earlier handoff update.";
  return { ...previous, updates: [...previous.updates, update] };
}
