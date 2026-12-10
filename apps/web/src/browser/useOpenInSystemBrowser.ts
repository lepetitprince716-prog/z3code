import type { EnvironmentId } from "@t3tools/contracts";
import {
  isLocalLoopbackHost,
  isPrivateNetworkHost,
  isWildcardHost,
} from "@t3tools/shared/hostClassification";
import { isLoopbackHost } from "@t3tools/shared/loopbackHost";
import { msg } from "gt-react";

import { isDesktopLocalConnectionTarget } from "~/connection/desktopLocal";
import { isElectron } from "~/env";
import { useStableCallback } from "~/hooks/useStableCallback";
import { m } from "~/i18n/messages";
import { readLocalApi } from "~/localApi";
import { readPreparedConnection } from "~/state/session";

/** The port of an http(s) URL on a loopback or wildcard host; null for any other URL. */
export function loopbackWebPort(url: string): number | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (!isLoopbackHost(parsed.hostname) && !isWildcardHost(parsed.hostname)) return null;
    return Number(parsed.port || (parsed.protocol === "https:" ? 443 : 80));
  } catch {
    return null;
  }
}

/**
 * The address the system browser reaches an environment's loopback server at: the URL itself on
 * the desktop's own backends, otherwise the environment's private-network address.
 */
export function resolveReachableExternalServerUrl(
  environmentId: EnvironmentId,
  rawUrl: string,
): string {
  const connection = readPreparedConnection(environmentId);
  if (!connection) throw new Error(`Environment ${environmentId} is not connected.`);
  const source = new URL(rawUrl);
  const target = connection.target;
  // Loopback servers on the desktop's own primary and WSL backends answer on this machine's localhost.
  if (
    isElectron &&
    (target._tag === "PrimaryConnectionTarget" || isDesktopLocalConnectionTarget(target))
  ) {
    return source.toString();
  }
  const environmentHost = new URL(connection.httpBaseUrl).hostname.replace(/^\[|\]$/g, "");
  if (!isPrivateNetworkHost(environmentHost)) {
    throw new Error("This environment's server address is not reachable on a private network.");
  }
  const resolved = new URL(source);
  // Keep explicit loopback hosts on web; fall back to localhost so the browser reaches IPv4 or IPv6.
  resolved.hostname = isLocalLoopbackHost(environmentHost)
    ? !isElectron && isLocalLoopbackHost(source.hostname)
      ? source.hostname
      : "localhost"
    : environmentHost.includes(":")
      ? `[${environmentHost}]`
      : environmentHost;
  return resolved.toString();
}

/**
 * Opens a URL from an environment's output in the system browser. That browser reaches another
 * machine's loopback only through the environment's private address, so those URLs open through
 * it or not at all.
 */
export function useOpenInSystemBrowser(
  environmentId: EnvironmentId | null,
): (url: string) => Promise<void> {
  return useStableCallback(async (url: string) => {
    const api = readLocalApi();
    if (!api) throw new Error(m(msg("Link opening is unavailable.")));
    const port = loopbackWebPort(url);
    if (environmentId === null || port === null) {
      await api.shell.openExternal(url);
      return;
    }
    let reachable: string;
    try {
      reachable = resolveReachableExternalServerUrl(environmentId, url);
    } catch {
      throw new Error(
        m(msg`localhost:${{ port }} runs on another machine that this browser can't reach.`),
      );
    }
    await api.shell.openExternal(reachable);
  });
}
