import { connectionStatusTitle } from "@t3tools/client-runtime/connection";
import {
  createFilesystemEnvironmentAtoms,
  resolveFilesystemReadAccess,
} from "@t3tools/client-runtime/state/filesystem";
import type { EnvironmentId } from "@t3tools/contracts";

import { connectionAtomRuntime } from "../connection/runtime";
import { m, type MessageResolver } from "../i18n/messages";
import { useEnvironmentPresentation } from "./presentation";
import { useEnvironmentQuery } from "./query";
import { environmentSession } from "./session";

export const filesystemEnvironment = createFilesystemEnvironmentAtoms(connectionAtomRuntime);

export function useFilesystemReadAccess(
  environmentId: EnvironmentId | null,
  resolve: MessageResolver = m,
) {
  const session = useEnvironmentQuery(
    environmentId === null ? null : environmentSession.sessionStateAtom(environmentId),
    resolve,
  );
  const environment = useEnvironmentPresentation(environmentId);
  const connection = environment.presentation?.connection ?? null;
  const access = resolveFilesystemReadAccess(
    {
      isCatalogReady: environment.isReady,
      connection,
      session: session.data,
      sessionError: session.error,
    },
    resolve,
  );
  // Without a connection, requests fail with the transport's own words, such as an address and a
  // status code.
  const disconnected =
    connection === null || connection.phase === "connected"
      ? null
      : connectionStatusTitle(connection, resolve);
  const isComingBack = connection?.phase === "connecting" || connection?.phase === "reconnecting";
  return {
    ...access,
    error: access.error !== null && isComingBack ? disconnected : access.error,
    /** What to say instead of a failed request's error; null while connected. */
    disconnected,
  };
}
