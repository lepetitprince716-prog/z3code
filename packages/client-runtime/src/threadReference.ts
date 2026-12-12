import type { ComposerContextClipboardFragment, ScopedThreadRef } from "@t3tools/contracts";
import { threadContextRecord } from "@t3tools/shared/composerContextReferences";
import { threadPageLink } from "@t3tools/shared/threadLinks";

import { mFallback, msg } from "gt-i18n";
import type { M } from "gt-i18n";

export interface ThreadReferenceCopyTarget {
  readonly kind: "thread";
  /** The link opens the thread on this client. */
  readonly value: string;
  /** What a toast or palette row shows for the copy. */
  readonly description: string;
  /** z3code's clipboard format, which pastes a thread back into a composer as a chip. */
  readonly fragment?: ComposerContextClipboardFragment;
  readonly clipboardTarget: string;
  readonly successTitle: string;
  readonly failureTitle: string;
}

/**
 * A link to the thread at the client's origin. It
 * pastes back as a chip into any composer whose agent reads that thread's machine.
 */
export function threadChipCopyTarget(
  threadRef: ScopedThreadRef,
  title: string,
  origin: string,
  resolve: M = mFallback,
): ThreadReferenceCopyTarget {
  const record = threadContextRecord(threadRef, title);
  const value = threadPageLink(threadRef, origin);
  return {
    kind: "thread",
    value,
    description: record.title,
    fragment: {
      version: 1,
      source: { environmentId: threadRef.environmentId, threadPageUrl: value },
      records: [record],
    },
    clipboardTarget: "thread",
    successTitle: resolve(msg("Thread copied")),
    failureTitle: resolve(msg("Failed to copy thread")),
  };
}
