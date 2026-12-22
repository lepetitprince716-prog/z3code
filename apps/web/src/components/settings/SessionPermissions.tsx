import { type EnvironmentId, sessionGrantsScope } from "@t3tools/contracts";
import {
  AUTH_SCOPE_OPTIONS,
  sessionPermissionsUnavailableMessage,
} from "@t3tools/shared/authScopeOptions";
import { T, useGT, useMessages } from "gt-react";
import { useEnvironmentSessionState } from "~/state/session";

export function SessionPermissions({
  environmentId,
  connected,
  routeContext = false,
}: {
  readonly environmentId: EnvironmentId;
  readonly connected: boolean;
  readonly routeContext?: boolean;
}) {
  const gt = useGT();
  const messages = useMessages();
  const session = useEnvironmentSessionState(environmentId);
  return connected && !session.hasError && !session.isPending && session.data?.authenticated ? (
    <div className="space-y-2 text-xs">
      <p className="text-muted-foreground">
        {routeContext ? (
          <T>For the address in use. Other addresses may allow something else.</T>
        ) : (
          <T>What this browser may do here.</T>
        )}
      </p>
      <ul className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
        {AUTH_SCOPE_OPTIONS.map(({ scope, title }) => (
          <li key={scope} className="flex items-start justify-between gap-3">
            <span>{messages(title)}</span>
            <span className="shrink-0 text-muted-foreground">
              {sessionGrantsScope(session.data!, scope)
                ? gt({ context: "permission state" })`Allowed`
                : gt`Not granted`}
            </span>
          </li>
        ))}
      </ul>
    </div>
  ) : (
    <p className="text-xs text-muted-foreground">
      {sessionPermissionsUnavailableMessage(
        {
          connected,
          failed: session.hasError,
          rejected:
            !session.hasError && !session.isPending && session.data?.authenticated === false,
        },
        messages,
      )}
    </p>
  );
}
