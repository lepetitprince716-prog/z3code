import type { ScopedThreadRef } from "@t3tools/contracts";
import type { MouseEvent } from "react";

import { useOpenInSystemBrowser } from "./useOpenInSystemBrowser";

/** Opens a link in the system browser; rejects when the browser cannot be reached. */
export function useOpenLink(
  threadRef: ScopedThreadRef | null | undefined,
): (url: string) => Promise<void> {
  return useOpenInSystemBrowser(threadRef?.environmentId ?? null);
}

/** Opens a link drawn as a button the way a click on a plain link would. */
export function useOpenLinkButton(threadRef: ScopedThreadRef | null | undefined) {
  const openLink = useOpenLink(threadRef);
  return (event: MouseEvent<HTMLElement>, url: string) => {
    if (event.button > 1) return;
    event.preventDefault();
    event.stopPropagation();
    void openLink(url).catch((error: unknown) => console.error(error));
  };
}
