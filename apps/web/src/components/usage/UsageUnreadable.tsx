import type { EnvironmentId } from "@t3tools/contracts";
import { useGT } from "gt-react";
import type { ReactNode } from "react";

import { useEnvironments } from "../../state/environments";
import type { EnvironmentUsageStatus } from "../../state/usage";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty";
import { ReconnectButton, useOpeningAttempt, WorkstationAwayReason } from "../WorkstationReconnect";

function useAwayWorkstations(statuses: readonly EnvironmentUsageStatus[]) {
  const { environments } = useEnvironments();
  return environments.filter((environment) =>
    statuses.some(
      (status) => !status.isConnected && status.environmentId === environment.environmentId,
    ),
  );
}

/** Above figures that stay from before the last connection was lost. */
export function UsageAwayNotice({
  environments,
  includedIds,
}: {
  readonly environments: readonly EnvironmentUsageStatus[];
  /** The workstations whose figures are on the page. */
  readonly includedIds: ReadonlySet<EnvironmentId>;
}) {
  const gt = useGT();
  const away = useAwayWorkstations(environments);
  return away.map((environment) => (
    <div
      key={environment.environmentId}
      role="status"
      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl bg-muted px-4 py-3"
    >
      <p className="min-w-0 flex-1 basis-60 text-sm text-foreground">
        {includedIds.has(environment.environmentId)
          ? gt`${{ environment: environment.label }} is not connected. Its use from before is included here.`
          : gt`${{ environment: environment.label }} is not connected, so its use is missing here.`}
      </p>
      <ReconnectButton environment={environment} size="sm" variant="outline" />
    </div>
  ));
}

/** In place of the figures while no selected workstation can report any. */
export function UsageUnreadable({
  environments,
  skeleton,
}: {
  readonly environments: readonly EnvironmentUsageStatus[];
  readonly skeleton: ReactNode;
}) {
  const gt = useGT();
  const away = useAwayWorkstations(environments);
  const refused = environments.filter(({ isConnected, error }) => isConnected && error !== null);
  const isOpening = useOpeningAttempt(
    away.every(({ connection }) => connection.phase === "connecting"),
  );
  if ((isOpening || away.length === 0) && refused.length < environments.length) return skeleton;
  return (
    <Empty>
      {away.map((environment) => (
        <div key={environment.environmentId} className="flex flex-col items-center gap-4">
          <EmptyHeader>
            <EmptyTitle>{gt`${{ environment: environment.label }} is not connected`}</EmptyTitle>
            <EmptyDescription>
              <WorkstationAwayReason environment={environment} />
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <ReconnectButton environment={environment} size="sm" variant="outline" />
          </EmptyContent>
        </div>
      ))}
      {refused.map(({ environmentId, label, error }) => (
        <EmptyDescription key={environmentId}>
          {environments.length > 1 ? gt`${{ environment: label }}: ${{ error }}` : error}
        </EmptyDescription>
      ))}
    </Empty>
  );
}
