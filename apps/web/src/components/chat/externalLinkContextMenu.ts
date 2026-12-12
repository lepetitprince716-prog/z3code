import type { ContextMenuItem } from "@t3tools/contracts";
import { msg } from "gt-react";

import { m } from "../../i18n/messages";

type ExternalLinkContextMenuAction =
  | "open-external"
  | "open-in-ego-lite"
  | "copy-link"
  | "link-to-thread"
  | "unlink-from-thread";

type ExternalLinkContextMenuFailureOperation =
  | "show-link-context-menu"
  | "open-link-external"
  | "open-link-in-ego-lite"
  | "copy-link"
  | "link-pull-request-to-thread"
  | "unlink-pull-request-from-thread";

const FAILURE_OPERATION_BY_ACTION = {
  "open-external": "open-link-external",
  "open-in-ego-lite": "open-link-in-ego-lite",
  "copy-link": "copy-link",
  "link-to-thread": "link-pull-request-to-thread",
  "unlink-from-thread": "unlink-pull-request-from-thread",
} as const satisfies Record<ExternalLinkContextMenuAction, ExternalLinkContextMenuFailureOperation>;

const EXTERNAL_LINK_CONTEXT_MENU_ITEMS = [
  { id: "open-external", label: msg("Open in system browser") },
  { id: "open-in-ego-lite", label: msg("Open in ego lite") },
  { id: "copy-link", label: msg("Copy Link") },
] as const satisfies readonly ContextMenuItem<ExternalLinkContextMenuAction>[];

function externalLinkContextMenuItems(
  threadLinkAction: "link-to-thread" | "unlink-from-thread" | undefined,
  offersEgoLite: boolean,
): readonly ContextMenuItem<ExternalLinkContextMenuAction>[] {
  const items = EXTERNAL_LINK_CONTEXT_MENU_ITEMS.filter(
    (item) => offersEgoLite || item.id !== "open-in-ego-lite",
  ).map((item) => ({
    id: item.id,
    label: m(item.label),
  }));
  if (threadLinkAction === undefined) return items;
  return [
    {
      id: threadLinkAction,
      label:
        threadLinkAction === "link-to-thread"
          ? m(msg("Link to thread"))
          : m(msg("Unlink from thread")),
    },
    ...items,
  ];
}

interface ShowExternalLinkContextMenuOptions {
  readonly href: string;
  readonly position: { readonly x: number; readonly y: number };
  readonly threadLinkAction?: "link-to-thread" | "unlink-from-thread" | undefined;
  readonly showContextMenu: (
    items: readonly ContextMenuItem<ExternalLinkContextMenuAction>[],
    position: { readonly x: number; readonly y: number },
  ) => Promise<ExternalLinkContextMenuAction | null>;
  readonly openExternal: (href: string) => Promise<void>;
  /** Offered only when the thread's own machine has ego lite and this page runs on it. */
  readonly openInEgoLite?: ((href: string) => Promise<void>) | undefined;
  readonly copyLink: (href: string) => Promise<unknown>;
  readonly updateThreadLink?: (href: string, linked: boolean) => Promise<void>;
  readonly reportFailure: (
    operation: ExternalLinkContextMenuFailureOperation,
    cause: unknown,
  ) => void;
}

function resolveExternalWebLink(href: string | null | undefined): URL | null {
  if (!href) return null;
  try {
    const url = new URL(href.startsWith("//") ? `https:${href}` : href);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url;
  } catch {
    return null;
  }
}

export function resolveExternalWebLinkHref(href: string | null | undefined): string | null {
  return resolveExternalWebLink(href)?.href ?? null;
}

export function resolveExternalWebLinkHost(href: string | undefined): string | null {
  return resolveExternalWebLink(href)?.hostname || null;
}

export async function showExternalLinkContextMenu({
  href,
  position,
  threadLinkAction,
  showContextMenu,
  openExternal,
  openInEgoLite,
  copyLink,
  updateThreadLink,
  reportFailure,
}: ShowExternalLinkContextMenuOptions): Promise<void> {
  let action: ExternalLinkContextMenuAction | null;
  try {
    action = await showContextMenu(
      externalLinkContextMenuItems(threadLinkAction, openInEgoLite !== undefined),
      position,
    );
  } catch (cause) {
    reportFailure("show-link-context-menu", cause);
    return;
  }

  try {
    if (action === "open-external") {
      await openExternal(href);
    } else if (action === "open-in-ego-lite") {
      await openInEgoLite?.(href);
    } else if (action === "copy-link") {
      await copyLink(href);
    } else if (action === "link-to-thread" || action === "unlink-from-thread") {
      await updateThreadLink?.(href, action === "link-to-thread");
    }
  } catch (cause) {
    if (action) reportFailure(FAILURE_OPERATION_BY_ACTION[action], cause);
  }
}
