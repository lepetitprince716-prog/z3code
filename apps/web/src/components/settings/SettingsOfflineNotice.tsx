import type { EnvironmentId } from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { type ReactNode, useState } from "react";

import { useEnvironmentStateHeldFor } from "../../hooks/useEnvironmentDisconnectDelay";
import type { EnvironmentPresentation } from "../../state/environments";
import { ENVIRONMENT_RECONNECT_WARNING_GRACE_MS } from "../ChatView.logic";
import { Button } from "../ui/button";
import { ReconnectButton, WorkstationAwayReason } from "../WorkstationReconnect";
import { SettingsGroup } from "./SettingsGroup";
import { SettingsRow } from "./settingsLayout";

function OpenWorkstations() {
  return (
    <Button size="sm" variant="outline" render={<Link to="/settings/connections" />}>
      <T>Open Workstations</T>
    </Button>
  );
}

/** Says that a workstation is away, why, and offers the one step that can bring it back. */
export function WorkstationAwayRow({
  environment,
}: {
  readonly environment: EnvironmentPresentation;
}) {
  const gt = useGT();
  return (
    <SettingsRow
      role="status"
      title={gt`${{ environment: environment.label }} is not connected`}
      description={<WorkstationAwayReason environment={environment} />}
      control={
        environment.connection.phase === "unsupported" ? (
          <OpenWorkstations />
        ) : (
          <ReconnectButton environment={environment} size="sm" variant="outline" />
        )
      }
    />
  );
}

function OfflineGroup({ children }: { readonly children: ReactNode }) {
  return (
    <div className="scrollbar-gutter-both shrink-0 overflow-hidden">
      <div className="mx-auto w-full max-w-3xl px-3 pt-4 md:px-6">
        <SettingsGroup>{children}</SettingsGroup>
      </div>
    </div>
  );
}

/** Whether the workstation a page applies to is still being tried and may be back in a moment. */
export function useSettingsConnecting(environments: readonly EnvironmentPresentation[]) {
  const only = environments.length === 1 ? environments[0]! : null;
  const phase = only?.connection.phase;
  const trying = only && (phase === "connecting" || phase === "reconnecting") ? only : null;
  const tryingTooLong = useEnvironmentStateHeldFor(
    trying?.environmentId ?? null,
    ENVIRONMENT_RECONNECT_WARNING_GRACE_MS,
  );
  const waiting = trying !== null && !tryingTooLong;
  // Once the notice has offered Reconnect it stays until the workstation is back, so that the
  // button is still there if the attempt fails.
  const [offeredFor, setOfferedFor] = useState<EnvironmentId | null>(null);
  const offers =
    only !== null && phase !== "connected" && (!waiting || offeredFor === only.environmentId);
  const nextOfferedFor = offers ? only.environmentId : null;
  if (nextOfferedFor !== offeredFor) setOfferedFor(nextOfferedFor);
  return waiting && !offers;
}

/** Stands above a settings page while no workstation it applies to is connected. */
export function SettingsOfflineNotice({
  environments,
  connecting,
  quiet,
}: {
  readonly environments: readonly EnvironmentPresentation[];
  readonly connecting: boolean;
  /** The page still shows its last known values, so a short break is not worth a line. */
  readonly quiet: boolean;
}) {
  const gt = useGT();
  const only = environments.length === 1 ? environments[0]! : null;
  if (only && connecting)
    return quiet ? null : (
      <OfflineGroup>
        <SettingsRow role="status" title={gt`Connecting to ${{ environment: only.label }}…`} />
      </OfflineGroup>
    );
  return (
    <OfflineGroup>
      {only ? (
        <WorkstationAwayRow environment={only} />
      ) : (
        <SettingsRow
          role="status"
          title={gt`No workstation is connected`}
          control={<OpenWorkstations />}
        />
      )}
    </OfflineGroup>
  );
}
