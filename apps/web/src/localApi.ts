import type {
  ConfirmDialogOptions,
  ContextMenuItem,
  ContextMenuSource,
  LocalApi,
} from "@t3tools/contracts";
import { msg } from "gt-react";

import { isWebUrl } from "./lib/webUrl";
import { requestConfirmDialog } from "./confirmDialog";
import { dismissContextMenu, showContextMenuFallback } from "./contextMenuFallback";
import { readBrowserClientSettings, writeBrowserClientSettings } from "./clientPersistenceStorage";
import { m } from "./i18n/messages";

let cachedApi: LocalApi | undefined;

export function createLocalApi(): LocalApi {
  return {
    dialogs: {
      confirm: async (message, options?: ConfirmDialogOptions) => {
        return requestConfirmDialog(message, options) ?? false;
      },
    },
    shell: {
      openExternal: async (url) => {
        if (!isWebUrl(url)) throw new Error(m(msg("Couldn't open link.")));
        // `noopener` makes open() return null even on success, so open a blank tab to detect a
        // blocked pop-up, then navigate it through a `noreferrer` link to keep our origin private.
        const opened = window.open("", "_blank");
        if (!opened) throw new Error(m(msg("Couldn't open link.")));
        opened.opener = null;
        const link = opened.document.createElement("a");
        link.href = url;
        link.rel = "noreferrer";
        opened.document.body.append(link);
        link.click();
      },
    },
    contextMenu: {
      show: async <T extends string>(
        items: readonly ContextMenuItem<T>[],
        position?: { x: number; y: number },
        source?: ContextMenuSource,
        title?: string,
      ): Promise<T | null> => {
        return showContextMenuFallback(items, position, source, title);
      },
      close: async () => {
        dismissContextMenu();
      },
    },
    persistence: {
      getClientSettings: async () => {
        return readBrowserClientSettings();
      },
      setClientSettings: async (settings) => {
        writeBrowserClientSettings(settings);
      },
    },
  };
}

export function readLocalApi(): LocalApi | undefined {
  if (typeof window === "undefined") return undefined;
  if (cachedApi) return cachedApi;

  cachedApi = createLocalApi();
  return cachedApi;
}

export function ensureLocalApi(): LocalApi {
  const api = readLocalApi();
  if (!api) {
    throw new Error("Local API not found");
  }
  return api;
}
