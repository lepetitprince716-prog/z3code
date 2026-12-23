import { Link } from "@tanstack/react-router";
import { AuthDiagnosticsReadScope, ProviderInstanceId } from "@t3tools/contracts";
import { msg, T, useGT, useMessages } from "gt-react";
import { RefreshCwIcon } from "lucide-react";

import { useClientSettings } from "../../hooks/useSettings";
import { formatBytes } from "../../lib/formatBytes";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useEnvironmentScope } from "../../state/session";
import { textGeneratorDisplayName } from "../../textGenerators";
import { formatDateTimeTimestamp } from "../../timestampFormat";
import { Button } from "../ui/button";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";
import { SettingsEmpty } from "./SettingsEmpty";
import { SettingsFoldedText } from "./SettingsFold";
import { SettingsGroup } from "./SettingsGroup";
import { useSettingsScope } from "./SettingsScopeContext";

const endpointNames = new Map([
  ["observability.otlpTracesUrl", msg("Traces endpoint")],
  ["observability.otlpMetricsUrl", msg("Metrics endpoint")],
  ["observability.otlpLogsUrl", msg("Logs endpoint")],
]);

function DestinationSetting({ source }: { source: string }) {
  const gt = useGT();
  const m = useMessages();
  const { environment } = useSettingsScope();
  const endpoint = endpointNames.get(source);
  const id = source.slice("textGenerators.".length, -".baseUrl".length);
  const generator = endpoint
    ? undefined
    : environment?.serverConfig?.settings.textGenerators[ProviderInstanceId.make(id)];
  return (
    <Link
      className="underline decoration-border underline-offset-4 hover:text-foreground"
      to={endpoint ? "/settings/diagnostics" : "/settings/providers"}
      hash={endpoint ? "telemetry-export" : "text-generators"}
      search={{ machine: environment?.environmentId }}
    >
      {endpoint
        ? m(endpoint)
        : gt`Text generator: ${{ name: generator ? textGeneratorDisplayName(generator) : id }}`}
    </Link>
  );
}

export function NetworkSettingsPanel() {
  const gt = useGT();
  const m = useMessages();
  const { environment } = useSettingsScope();
  const environmentId = environment?.environmentId ?? null;
  const canRead = useEnvironmentScope(environmentId, AuthDiagnosticsReadScope);
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const { data, error, isPending, refresh } = useEnvironmentQuery(
    canRead && environmentId !== null
      ? serverEnvironment.networkDiagnostics({ environmentId, input: {} })
      : null,
    m,
  );

  return (
    <SettingsPageContainer
      actions={
        canRead ? (
          <Button
            size="sm"
            variant="outline"
            aria-disabled={isPending || undefined}
            onClick={refresh}
          >
            <RefreshCwIcon aria-hidden="true" />
            <T>Refresh</T>
          </Button>
        ) : null
      }
    >
      {data ? null : (
        <SettingsGroup>
          <SettingsEmpty
            title={
              !canRead
                ? gt`You need permission to view diagnostics.`
                : error === null
                  ? gt`Loading…`
                  : gt`Couldn't read the network use of this workstation`
            }
          >
            {error === null ? null : (
              <SettingsFoldedText summary={gt`Details`}>{error}</SettingsFoldedText>
            )}
          </SettingsEmpty>
        </SettingsGroup>
      )}
      {data ? (
        <>
          {error ? (
            <p role="alert" className="px-4 text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <SettingsSection id="network" title={gt`Allowed destinations`}>
            {data.destinations.length === 0 ? (
              <SettingsRow title={gt`This server can only connect to itself.`} />
            ) : (
              data.destinations.map(({ host, settings, linked }) => (
                <SettingsRow
                  key={host}
                  title={<span className="break-all">{host}</span>}
                  description={
                    <span className="flex flex-wrap gap-x-3 gap-y-1">
                      {settings.map((source) => (
                        <DestinationSetting key={source} source={source} />
                      ))}
                      {linked ? (
                        <Link
                          to="/settings/connections"
                          hash="linked-environments"
                          search={{ machine: environmentId ?? undefined }}
                          className="underline decoration-border underline-offset-4 hover:text-foreground"
                        >
                          <T>Linked workstation</T>
                        </Link>
                      ) : null}
                    </span>
                  }
                />
              ))
            )}
          </SettingsSection>
          {data.workstations.length > 0 ? (
            <SettingsSection title={gt`Workstations this page can reach`}>
              {data.workstations.map(({ origin, name }) => (
                <SettingsRow
                  key={origin}
                  title={<span className="break-all">{origin}</span>}
                  description={
                    <Link
                      to="/settings/connections"
                      hash="remote-environments"
                      className="underline decoration-border underline-offset-4 hover:text-foreground"
                    >
                      {name ?? gt`Workstations`}
                    </Link>
                  }
                />
              ))}
            </SettingsSection>
          ) : null}
          <SettingsSection
            title={gt`Blocked connections`}
            headerAction={
              <span className="text-xs tabular-nums text-muted-foreground">
                {gt`Total: ${{ count: data.refusals.total }}`}
              </span>
            }
          >
            {data.refusals.total === 0 ? (
              <SettingsRow title={gt`No connections have been blocked.`} />
            ) : (
              data.refusals.recent
                .toReversed()
                .map(({ time, protocol, host, port, callSite }, index) => {
                  const sequence = data.refusals.total - index;
                  const address =
                    port === undefined
                      ? host
                      : `${host.includes(":") ? `[${host}]` : host}:${port}`;
                  const iso = new Date(time).toISOString();
                  return (
                    <div key={sequence} className="min-w-0 px-3 py-2 text-sm">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                        <span className="break-all">
                          {protocol.toUpperCase()} {address}
                        </span>
                        <time className="text-xs tabular-nums text-muted-foreground" dateTime={iso}>
                          {formatDateTimeTimestamp(iso, timestampFormat)}
                        </time>
                      </div>
                      {callSite ? (
                        <code className="block break-all text-xs text-muted-foreground">
                          {callSite}
                        </code>
                      ) : null}
                    </div>
                  );
                })
            )}
          </SettingsSection>
          <SettingsSection title={gt`Outgoing traffic`} hideTitle>
            <SettingsRow
              title={gt`Sent to other hosts since server startup`}
              control={<span className="text-sm tabular-nums">{formatBytes(data.bytesSent)}</span>}
            />
          </SettingsSection>
        </>
      ) : null}
    </SettingsPageContainer>
  );
}
