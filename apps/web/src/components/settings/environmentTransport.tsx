import {
  type ConnectionTarget,
  connectionRouteId,
  connectionRouteLabelText,
  connectionRoutes,
  routeHttpBaseUrl,
} from "@t3tools/client-runtime/connection";

import { msg, useMessages } from "gt-react";

import type { EnvironmentPresentation } from "~/state/environments";
import { usePreparedConnection } from "~/state/session";
import { m, type MessageResolver } from "../../i18n/messages";

export function environmentTransportLabel(
  environment: EnvironmentPresentation,
  activeTarget: ConnectionTarget | null = null,
  resolve: MessageResolver = m,
): string {
  const { entry } = environment;
  if (entry.target._tag === "PrimaryConnectionTarget") return resolve(msg("This workstation"));
  const routes = connectionRoutes(entry);
  const active =
    activeTarget === null
      ? undefined
      : routes.find((route) => connectionRouteId(route.target) === connectionRouteId(activeTarget));
  const route = active ?? routes[0]!;
  const label =
    routes.length === 1
      ? (environment.displayUrl ?? resolve(msg("Remote link")))
      : active === undefined
        ? connectionRouteLabelText(route, resolve)
        : resolve(msg`via ${{ route: connectionRouteLabelText(route, resolve) }}`);
  return routeHttpBaseUrl(route)?.startsWith("http:")
    ? resolve(msg`${{ label }} · Unencrypted HTTP`)
    : label;
}

export function useEnvironmentTransportLabel(environment: EnvironmentPresentation): string {
  const prepared = usePreparedConnection(environment.environmentId);
  const resolve = useMessages();
  return environmentTransportLabel(
    environment,
    environment.connection.phase === "connected" && prepared._tag === "Some"
      ? prepared.value.target
      : null,
    resolve,
  );
}

export function EnvironmentTransportLabel(props: {
  readonly environment: EnvironmentPresentation;
}) {
  return useEnvironmentTransportLabel(props.environment);
}
