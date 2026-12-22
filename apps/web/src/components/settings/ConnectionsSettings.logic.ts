import * as DateTime from "effect/DateTime";
import type { TimestampFormat } from "@t3tools/contracts/settings";
import { msg } from "gt-react";

import { getPairingTokenFromUrl, setPairingTokenOnUrl } from "@t3tools/shared/remote";
import { m, type MessageResolver } from "../../i18n/messages";
import {
  formatDateTimeTimestamp,
  formatElapsedDurationLabel,
  formatRelativeTimeLabel,
} from "../../timestampFormat";
import {
  isLoopbackHostname,
  type ServerClientSessionRecord,
  type ServerPairingLinkRecord,
} from "~/environments/primary";
import {
  type AuthClientSession,
  type AuthGrantScope,
  type AuthPairingLink,
  AuthDiagnosticsReadScope,
  AuthFilesystemReadScope,
  AuthOrchestrationReadScope,
  AuthStandardClientScopes,
  AuthTerminalOperateScope,
  AuthTerminalReadScope,
  type EnvironmentId,
  type ServerAuthPolicy,
} from "@t3tools/contracts";

export const PAIRING_PRESETS = {
  standard: AuthStandardClientScopes,
  "read-only": [
    AuthOrchestrationReadScope,
    AuthFilesystemReadScope,
    AuthDiagnosticsReadScope,
    AuthTerminalReadScope,
  ],
} as const satisfies Record<string, ReadonlyArray<AuthGrantScope>>;

export type PairingPreset = keyof typeof PAIRING_PRESETS;

/** Keep terminal:read with terminal:operate to avoid creating unseen shells on every script run. */
export function togglePairingScopeSelection(
  current: ReadonlyArray<AuthGrantScope>,
  scope: AuthGrantScope,
  checked: boolean,
): ReadonlyArray<AuthGrantScope> {
  const without = (scopes: ReadonlyArray<AuthGrantScope>) =>
    scopes.filter((currentScope) => currentScope !== scope);
  if (!checked) {
    return scope === AuthTerminalReadScope
      ? without(current).filter((currentScope) => currentScope !== AuthTerminalOperateScope)
      : without(current);
  }
  const next = [...without(current), scope];
  return scope === AuthTerminalOperateScope && !next.includes(AuthTerminalReadScope)
    ? [...next, AuthTerminalReadScope]
    : next;
}

export function canRevokeOtherClients(
  clientSessions: ReadonlyArray<{ readonly current: boolean }> | null,
): boolean {
  return clientSessions === null || clientSessions.some((session) => !session.current);
}

/** One short line; the full date belongs to the expanded row. */
export function clientSessionStatus(
  session: Pick<ServerClientSessionRecord, "current" | "connected" | "lastConnectedAt">,
  nowMs: number,
  resolve: MessageResolver = m,
): string {
  const { lastConnectedAt } = session;
  if (session.current || session.connected) {
    if (!lastConnectedAt) return resolve(msg("Connected"));
    // Below this the duration itself reads "just now".
    if (nowMs - Date.parse(lastConnectedAt) < 5_000) return resolve(msg("Connected just now"));
    return resolve(
      msg`Connected for ${{ duration: formatElapsedDurationLabel(lastConnectedAt, nowMs, resolve) }}`,
    );
  }
  if (!lastConnectedAt) return resolve(msg("Not connected yet."));
  return resolve(
    msg`Last connected ${{ ago: formatRelativeTimeLabel(lastConnectedAt, nowMs, resolve) }}`,
  );
}

export function formatAccessTimestamp(value: string, timestampFormat: TimestampFormat): string {
  return formatDateTimeTimestamp(value, timestampFormat) || value;
}

export function parsePairingUrlFields(
  input: string,
): { readonly host: string; readonly pairingCode: string } | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  try {
    const urlLikeInput =
      /^[a-zA-Z][a-zA-Z\d+.-]*:\/\//u.test(trimmed) || trimmed.startsWith("//")
        ? trimmed
        : `https://${trimmed}`;
    const url = new URL(urlLikeInput, window.location.origin);
    const pairingCode = getPairingTokenFromUrl(url);
    if (!pairingCode) return null;
    return {
      host: url.origin,
      pairingCode,
    };
  } catch {
    return null;
  }
}

export function parseRemotePairingFields(
  input: {
    readonly host: string;
    readonly pairingCode: string;
  },
  resolve: MessageResolver = m,
): {
  readonly host: string;
  readonly pairingCode: string;
} {
  const parsedPairingUrl = parsePairingUrlFields(input.host);
  if (parsedPairingUrl) return parsedPairingUrl;

  const host = input.host.trim();
  const pairingCode = input.pairingCode.trim();
  if (!host) {
    throw new Error(resolve(msg("Enter the address of the workstation.")));
  }
  if (!pairingCode) {
    throw new Error(resolve(msg("Enter a pairing code.")));
  }
  return { host, pairingCode };
}

export function sortDesktopPairingLinks(links: ReadonlyArray<ServerPairingLinkRecord>) {
  return [...links].toSorted(
    (left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime(),
  );
}

export function sortDesktopClientSessions(sessions: ReadonlyArray<ServerClientSessionRecord>) {
  return [...sessions].toSorted((left, right) => {
    if (left.current !== right.current) {
      return left.current ? -1 : 1;
    }
    if (left.connected !== right.connected) {
      return left.connected ? -1 : 1;
    }
    return new Date(right.issuedAt).getTime() - new Date(left.issuedAt).getTime();
  });
}

export function toDesktopPairingLinkRecord(pairingLink: AuthPairingLink): ServerPairingLinkRecord {
  return {
    ...pairingLink,
    scopes: pairingLink.permissions ?? pairingLink.scopes,
    createdAt: DateTime.formatIso(pairingLink.createdAt),
    expiresAt: DateTime.formatIso(pairingLink.expiresAt),
  };
}

export function toDesktopClientSessionRecord(
  clientSession: AuthClientSession,
): ServerClientSessionRecord {
  return {
    ...clientSession,
    scopes: clientSession.permissions ?? clientSession.scopes,
    issuedAt: DateTime.formatIso(clientSession.issuedAt),
    expiresAt: DateTime.formatIso(clientSession.expiresAt),
    lastConnectedAt:
      clientSession.lastConnectedAt === null
        ? null
        : DateTime.formatIso(clientSession.lastConnectedAt),
  };
}

export function isServerNetworkAccessible(authPolicy: ServerAuthPolicy | null): boolean {
  return authPolicy === "remote-reachable";
}

export function resolveCurrentOriginPairingUrl(
  credential: string,
  currentHref: string = window.location.href,
): string | null {
  const url = new URL("/pair", currentHref);
  if ((url.protocol !== "http:" && url.protocol !== "https:") || isLoopbackHostname(url.hostname)) {
    return null;
  }
  return setPairingTokenOnUrl(url, credential).toString();
}

export function resolveAccessEnvironmentId(input: {
  readonly primaryEnvironmentId: EnvironmentId | null;
  readonly environments: ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly connected: boolean;
  }>;
  readonly selected: EnvironmentId | null;
}): EnvironmentId | null {
  const isListed = (environmentId: EnvironmentId | null) =>
    input.environments.some((environment) => environment.environmentId === environmentId);
  if (isListed(input.selected)) return input.selected;
  if (isListed(input.primaryEnvironmentId)) return input.primaryEnvironmentId;
  return (
    (input.environments.find((environment) => environment.connected) ?? input.environments[0])
      ?.environmentId ?? null
  );
}
