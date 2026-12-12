import { connectionRouteAddress, type ConnectionRoute } from "@t3tools/client-runtime/connection";
import { AuthSettingsWriteScope, type ServerSettings } from "@t3tools/contracts";
import { usePrimaryEnvironment } from "~/state/environments";
import { serverEnvironment } from "~/state/server";
import { useEnvironmentScope, useEnvironmentSessionState } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";

// The page's server issues its content policy, even when another workstation is selected.
export function useWorkstationDirectory() {
  const primary = usePrimaryEnvironment();
  const environmentId = primary?.environmentId;
  const current = primary?.serverConfig?.settings.workstations;
  const session = useEnvironmentSessionState(environmentId ?? null);
  const canWrite = useEnvironmentScope(environmentId ?? null, AuthSettingsWriteScope);
  const update = useAtomCommand(serverEnvironment.updateSettings, "Update workstation addresses");
  const save = async (workstations: ServerSettings["workstations"]) => {
    if (!environmentId || !canWrite) return false;
    const result = await update({ environmentId, input: { patch: { workstations } } });
    return result._tag === "Success";
  };

  return {
    // After a reload the catalog can be ready before the permissions needed to create a task link.
    ready:
      primary?.connection.phase === "connected" && current !== undefined && session.data !== null,
    includes: (origin: string) => current?.some((entry) => entry.origin === origin) ?? false,
    add: (origin: string) => save([...(current ?? []), { origin }]),
    remove: async (origins: readonly string[]) => {
      const next = current?.filter((entry) => !origins.includes(entry.origin));
      if (next && next.length !== current?.length) await save(next);
    },
  };
}

export function routeOrigins(routes: readonly ConnectionRoute[]) {
  return routes.flatMap((route) => {
    const address = connectionRouteAddress(route);
    return address ? [new URL(address).origin] : [];
  });
}
