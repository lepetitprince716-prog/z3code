import { createFileRoute, Link } from "@tanstack/react-router";
import { EnvironmentId, ProviderInstanceId } from "@t3tools/contracts";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { T, useGT } from "gt-react";

import { ProviderSettingsPanel } from "../components/settings/ProviderSettingsPanel";
import { SettingsEmpty } from "../components/settings/SettingsEmpty";
import { SettingsGroup } from "../components/settings/SettingsGroup";
import { SettingsPageContainer } from "../components/settings/settingsLayout";
import { useSettingsScope } from "../components/settings/SettingsScopeContext";
import { Button } from "../components/ui/button";

const decodeEnvironmentId = Schema.decodeUnknownOption(EnvironmentId);
const decodeProviderInstanceId = Schema.decodeUnknownOption(ProviderInstanceId);

function SettingsProvidersRoute() {
  const target = Route.useSearch();
  const { environment, scope } = useSettingsScope();
  const gt = useGT();
  if (!environment) {
    return (
      <SettingsPageContainer>
        <SettingsGroup>
          <SettingsEmpty
            title={
              scope.kind === "environment"
                ? gt`Reconnect ${{ label: scope.label }} to set up its providers.`
                : gt`Connect a workstation to set up its providers.`
            }
          >
            <Button size="sm" variant="outline" render={<Link to="/settings/connections" />}>
              <T>Open Workstations</T>
            </Button>
          </SettingsEmpty>
        </SettingsGroup>
      </SettingsPageContainer>
    );
  }
  return (
    <ProviderSettingsPanel
      environment={environment}
      instanceId={target.instanceId}
      projectIds={
        scope.kind === "project" || scope.kind === "checkout"
          ? scope.members
              .filter((member) => member.environmentId === environment.environmentId)
              .map((member) => member.id)
          : []
      }
    />
  );
}

export const Route = createFileRoute("/_chat/settings/providers")({
  validateSearch: (
    raw: Record<string, unknown>,
  ): { environmentId?: EnvironmentId; instanceId?: ProviderInstanceId | undefined } => {
    const environmentId = Option.getOrUndefined(decodeEnvironmentId(raw.environmentId));
    return {
      ...(environmentId ? { environmentId } : {}),
      // An explicit undefined stops an invalid raw id from surviving the router's search merge.
      instanceId: Option.getOrUndefined(decodeProviderInstanceId(raw.instanceId)),
    };
  },
  component: SettingsProvidersRoute,
});
