import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";

/**
 * Threads this page archived or deleted. The thread can leave the shell before the reply to the
 * command arrives, and only a removal from elsewhere needs a notice.
 */
const removedHere = new Set<string>();

export const wasThreadRemovedHere = (ref: ScopedThreadRef) => removedHere.has(scopedThreadKey(ref));

export const forgetThreadRemoval = (ref: ScopedThreadRef) =>
  void removedHere.delete(scopedThreadKey(ref));

/** Runs the command that removes a thread. */
export async function removeThreadHere<R extends { readonly _tag: "Success" | "Failure" }>(
  ref: ScopedThreadRef,
  remove: () => Promise<R>,
): Promise<R> {
  removedHere.add(scopedThreadKey(ref));
  const result = await remove();
  if (result._tag === "Failure") forgetThreadRemoval(ref);
  return result;
}
