import type { ScopedThreadRef } from "@t3tools/contracts";

import { useOpenInSystemBrowser } from "./useOpenInSystemBrowser";

/** Opens a link in the system browser; rejects when the browser cannot be reached. */
export function useOpenLink(
  threadRef: ScopedThreadRef | null | undefined,
): (url: string) => Promise<void> {
  return useOpenInSystemBrowser(threadRef?.environmentId ?? null);
}
