import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import type {
  EnvironmentId,
  ResourceAttributionEntry,
  ResourceTelemetryHistoryBucket,
  ResourceTelemetryProcess,
  ResourceTelemetryProcessCategory,
  ResourceTelemetryProcessSummary,
  ResourceTelemetrySnapshot,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import { msg, T, useGT, useMessages } from "gt-react";
import { ChevronDownIcon, ChevronRightIcon } from "lucide-react";
import { useContext, useState } from "react";

import { m, type MessageResolver } from "../../i18n/messages";
import { formatBytes } from "../../lib/formatBytes";
import {
  useResourceTelemetry,
  useResourceTelemetryHistory,
} from "../../lib/resourceTelemetryState";
import { serverEnvironment } from "../../state/server";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Skeleton } from "../ui/skeleton";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { toastManager } from "../ui/toast";
import {
  DiagnosticsCell,
  DiagnosticsReading,
  DiagnosticsReadings,
  DiagnosticsTable,
} from "./DiagnosticsTable";
import {
  formatCpuPercent,
  formatCpuTime,
  formatHistoryWindowLabel,
  formatSamplingStatus,
  processIdentityKey,
  resourceHistoryBarHeight,
  shouldShowResourceMonitorRetry,
  visibleResourceTelemetryProcesses,
} from "./ResourceTelemetryDiagnostics.logic";
import { SettingsSection } from "./settingsLayout";

const HISTORY_WINDOWS = [
  { windowMs: 5 * 60_000, bucketMs: 15_000 },
  { windowMs: 15 * 60_000, bucketMs: 30_000 },
  { windowMs: 30 * 60_000, bucketMs: 60_000 },
  { windowMs: 60 * 60_000, bucketMs: 2 * 60_000 },
] as const;

const formatRate = (value: number) => `${formatBytes(value)}/s`;

function formatDurationMicros(value: number): string {
  if (value < 1_000) return `${Math.round(value)} µs`;
  if (value < 1_000_000) return `${(value / 1_000).toFixed(2).replace(/\.0+$/, "")} ms`;
  return `${(value / 1_000_000).toFixed(2).replace(/\.0+$/, "")} s`;
}

function categoryLabel(
  category: ResourceTelemetryProcessCategory,
  resolve: MessageResolver = m,
): string {
  switch (category) {
    case "server":
      return resolve(msg("Server"));
    case "server-child":
      return resolve(msg("Server child"));
    case "provider-root":
      return resolve(msg("Provider"));
    case "terminal-root":
      return resolve(msg("Terminal"));
    case "electron-main":
      return resolve(msg("Electron main"));
    case "electron-renderer":
      return resolve(msg("Renderer"));
    case "electron-gpu":
      return "GPU";
    case "electron-utility":
      return resolve(msg("Electron utility"));
    case "resource-monitor":
      return resolve(msg("Monitor"));
    case "unknown-t3":
      return resolve(msg("z3code process"));
  }
}

/** Mount only while it is on screen: the subscription keeps the monitor sampling. */
export function ResourceTelemetryDiagnostics({
  environmentId,
}: {
  readonly environmentId: EnvironmentId;
}) {
  const gt = useGT();
  const registry = useContext(RegistryContext);
  const telemetry = useResourceTelemetry(environmentId);
  const canRetry = useAtomValue(
    serverEnvironment.retryResourceTelemetry.permissionAtom(environmentId),
  );
  const [isRetrying, setIsRetrying] = useState(false);
  const snapshot = telemetry.data;
  const nativeStatus = snapshot?.health.native.status ?? null;
  const needsRetry = shouldShowResourceMonitorRetry({ nativeStatus, error: telemetry.error });
  const hasReadings = snapshot !== null && snapshot.processes.length > 0;

  const retry = () => {
    setIsRetrying(true);
    void telemetry
      .retry()
      .then(() => {
        // The user can pick another period while the retry runs, so every period is read again.
        for (const input of HISTORY_WINDOWS) {
          registry.refresh(serverEnvironment.resourceTelemetryHistory({ environmentId, input }));
        }
      })
      .catch((error: unknown) => {
        toastManager.add({
          type: "error",
          title: gt`Could not restart resource monitor`,
          description:
            error instanceof Error
              ? (thrownErrorMessage(error, m) ?? error.message)
              : gt`The resource monitor retry failed.`,
        });
      })
      .finally(() => {
        setIsRetrying(false);
      });
  };

  return (
    <>
      <SettingsSection
        title={gt`Resource monitor`}
        headerAction={
          needsRetry && canRetry ? (
            <Button size="xs" variant="outline" disabled={isRetrying} onClick={retry}>
              {isRetrying ? <T>Starting…</T> : <T>Try to start it</T>}
            </Button>
          ) : null
        }
      >
        {snapshot === null && telemetry.error === null ? (
          <div aria-hidden className="flex flex-col gap-4 px-3 py-4 sm:px-4">
            <Skeleton className="h-4 w-2/5" />
            <Skeleton className="h-4 w-1/3" />
          </div>
        ) : needsRetry && !hasReadings ? (
          <MonitorMissing
            reason={
              snapshot === null
                ? telemetry.error
                : Option.getOrNull(snapshot.health.native.lastError)
            }
          />
        ) : snapshot === null ? null : (
          <MonitorReadings snapshot={snapshot} />
        )}
      </SettingsSection>
      {hasReadings ? (
        <>
          <ResourceTimeline environmentId={environmentId} />
          <SettingsSection title={gt`Process tree`}>
            <ProcessTree processes={snapshot.processes} />
          </SettingsSection>
        </>
      ) : null}
      {snapshot !== null && snapshot.attribution.entries.length > 0 ? (
        <SettingsSection title={gt`Reads and writes by operation`}>
          <AttributionTable entries={snapshot.attribution.entries} />
        </SettingsSection>
      ) : null}
    </>
  );
}

function MonitorMissing({ reason }: { readonly reason: string | null }) {
  return (
    <div className="space-y-1 px-3 py-3 sm:px-4">
      <p className="text-sm text-foreground">
        <T>
          Not running here. Everything above still works; only CPU use per process and its history
          are missing.
        </T>
      </p>
      {reason === null ? null : (
        <p className="text-xs [overflow-wrap:anywhere] text-secondary-label">{reason}</p>
      )}
    </div>
  );
}

function MonitorReadings({ snapshot }: { readonly snapshot: ResourceTelemetrySnapshot }) {
  const gt = useGT();
  const messages = useMessages();
  const { health } = snapshot;
  const all = snapshot.groups.allT3;
  return (
    <DiagnosticsReadings>
      <DiagnosticsReading label={gt`Sampling`}>
        {formatSamplingStatus(snapshot.sampleIntervalMs, messages)}
      </DiagnosticsReading>
      <DiagnosticsReading label={gt`Reads and writes now`}>
        {`${formatRate(all.ioReadBytesPerSecond)} · ${formatRate(all.ioWriteBytesPerSecond)}`}
      </DiagnosticsReading>
      <DiagnosticsReading label={gt`Processes started and ended`}>
        {`${all.processStarts} · ${all.processExits}`}
      </DiagnosticsReading>
      <DiagnosticsReading label={gt`Collection time`}>
        {formatDurationMicros(health.collectionDurationMicros)}
      </DiagnosticsReading>
      <DiagnosticsReading label={gt`Process scan`}>
        {gt`${{ retained: health.retainedProcessCount }}/${{ scanned: health.scannedProcessCount }} retained`}
      </DiagnosticsReading>
      {health.inaccessibleProcessCount > 0 ? (
        <DiagnosticsReading label={gt`Inaccessible`}>
          {health.inaccessibleProcessCount}
        </DiagnosticsReading>
      ) : null}
      <DiagnosticsReading label={gt`Used by the monitor itself`}>
        {`${formatCpuPercent(snapshot.groups.monitor.currentCpuPercent)}% · ${formatBytes(snapshot.groups.monitor.currentRssBytes)}`}
      </DiagnosticsReading>
      {Option.isSome(health.sidecarVersion) ? (
        <DiagnosticsReading label={gt`Version`}>{health.sidecarVersion.value}</DiagnosticsReading>
      ) : null}
      {Option.isSome(health.sidecarPid) ? (
        <DiagnosticsReading label={gt`PID`}>{health.sidecarPid.value}</DiagnosticsReading>
      ) : null}
      <DiagnosticsReading label={gt`Restarts`}>{health.restartCount}</DiagnosticsReading>
      {Option.isSome(health.native.lastError) ? (
        <DiagnosticsReading label={gt`Last error`}>
          {health.native.lastError.value}
        </DiagnosticsReading>
      ) : null}
    </DiagnosticsReadings>
  );
}

function ResourceTimeline({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const messages = useMessages();
  const [windowMs, setWindowMs] = useState<number>(15 * 60_000);
  const selected =
    HISTORY_WINDOWS.find((option) => option.windowMs === windowMs) ?? HISTORY_WINDOWS[1];
  const history = useResourceTelemetryHistory(selected, environmentId);
  const buckets = history.data?.buckets ?? [];
  return (
    <SettingsSection
      title={gt`Resource timeline`}
      headerAction={
        <ToggleGroup
          aria-label={gt`Resource history period`}
          variant="segmented"
          value={[String(windowMs)]}
          onValueChange={(next) => {
            if (next[0] !== undefined) setWindowMs(Number(next[0]));
          }}
        >
          {HISTORY_WINDOWS.map((option) => (
            <Toggle key={option.windowMs} value={String(option.windowMs)}>
              {formatHistoryWindowLabel(option.windowMs, messages)}
            </Toggle>
          ))}
        </ToggleGroup>
      }
    >
      {history.error === null ? null : (
        <p className="px-3 pt-3 text-xs text-muted-foreground sm:px-4">{history.error}</p>
      )}
      <div className="grid gap-x-6 gap-y-4 px-3 py-4 sm:grid-cols-3 sm:px-4">
        <TimelineBars
          label={gt`CPU average`}
          buckets={buckets}
          read={(bucket) => bucket.avgCpuPercent}
          format={(value) => `${formatCpuPercent(value)}%`}
        />
        <TimelineBars
          label={gt`Reads`}
          buckets={buckets}
          read={(bucket) => bucket.ioReadBytes}
          format={formatBytes}
        />
        <TimelineBars
          label={gt`Writes`}
          buckets={buckets}
          read={(bucket) => bucket.ioWriteBytes}
          format={formatBytes}
        />
      </div>
      <HistoryProcessTable processes={history.data?.topProcesses ?? []} />
    </SettingsSection>
  );
}

function TimelineBars({
  label,
  buckets,
  read,
  format,
}: {
  readonly label: string;
  readonly buckets: ReadonlyArray<ResourceTelemetryHistoryBucket>;
  readonly read: (bucket: ResourceTelemetryHistoryBucket) => number;
  readonly format: (value: number) => string;
}) {
  const gt = useGT();
  const peak = Math.max(0, ...buckets.map(read));
  const peakLabel = gt`peak ${{ value: format(peak) }}`;
  return (
    <figure className="m-0 min-w-0">
      <figcaption className="flex items-baseline justify-between gap-2 text-xs">
        <span className="text-foreground">{label}</span>
        <span className="text-muted-foreground tabular-nums">{peakLabel}</span>
      </figcaption>
      <div
        role="img"
        aria-label={`${label}, ${peakLabel}`}
        className="mt-2 flex h-14 items-end gap-px"
      >
        {buckets.map((bucket) => (
          <span
            key={DateTime.formatIso(bucket.startedAt)}
            className="min-w-0 flex-1 rounded-t-xs bg-running"
            style={{
              height: `${resourceHistoryBarHeight({ value: read(bucket), max: peak, minimumVisiblePercent: 3 })}%`,
            }}
          />
        ))}
      </div>
    </figure>
  );
}

function HistoryProcessTable({
  processes,
}: {
  readonly processes: ReadonlyArray<ResourceTelemetryProcessSummary>;
}) {
  const gt = useGT();
  const messages = useMessages();
  return (
    <DiagnosticsTable
      minWidth="min-w-160"
      empty={processes.length === 0 ? gt`No retained process samples in this window.` : null}
      columns={[
        { key: "process", label: gt`Process` },
        { key: "kind", label: gt`Category`, width: "w-24" },
        { key: "time", label: gt`CPU time`, numeric: true, width: "w-20" },
        { key: "peak-cpu", label: gt`Peak CPU`, numeric: true, width: "w-20" },
        { key: "peak-memory", label: gt`Peak memory`, numeric: true, width: "w-24" },
        { key: "read", label: gt`Read`, numeric: true, width: "w-20" },
        { key: "write", label: gt`Write`, numeric: true, width: "w-20" },
      ]}
    >
      {processes.map((process) => (
        <tr key={processIdentityKey(process)}>
          <DiagnosticsCell strong>
            <ProcessName process={process} />
          </DiagnosticsCell>
          <DiagnosticsCell>{categoryLabel(process.category, messages)}</DiagnosticsCell>
          <DiagnosticsCell numeric>
            {formatCpuTime(process.cpuTimeMs / 1_000, messages)}
          </DiagnosticsCell>
          <DiagnosticsCell numeric>{formatCpuPercent(process.maxCpuPercent)}%</DiagnosticsCell>
          <DiagnosticsCell numeric>{formatBytes(process.peakRssBytes)}</DiagnosticsCell>
          <DiagnosticsCell numeric>{formatBytes(process.ioReadBytes)}</DiagnosticsCell>
          <DiagnosticsCell numeric>{formatBytes(process.ioWriteBytes)}</DiagnosticsCell>
        </tr>
      ))}
    </DiagnosticsTable>
  );
}

function ProcessName({
  process,
}: {
  readonly process: Pick<ResourceTelemetryProcess, "name" | "command">;
}) {
  return (
    <SharedTooltipTrigger
      render={<span className="block truncate">{process.name || process.command}</span>}
      label={process.command || process.name}
      variant="code"
    />
  );
}

function ProcessTree({
  processes,
}: {
  readonly processes: ReadonlyArray<ResourceTelemetryProcess>;
}) {
  const gt = useGT();
  const messages = useMessages();
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const toggle = (key: string) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  return (
    <DiagnosticsTable
      minWidth="min-w-180"
      empty={null}
      columns={[
        { key: "process", label: gt`Process` },
        { key: "kind", label: gt`Category`, width: "w-24" },
        { key: "cpu", label: gt`CPU`, numeric: true, width: "w-16" },
        { key: "memory", label: gt`Memory`, numeric: true, width: "w-20" },
        { key: "read", label: gt`Read/s`, numeric: true, width: "w-24" },
        { key: "write", label: gt`Write/s`, numeric: true, width: "w-24" },
        { key: "pid", label: gt`PID`, numeric: true, width: "w-20" },
      ]}
    >
      {visibleResourceTelemetryProcesses(processes, collapsed).map((process) => {
        const key = processIdentityKey(process);
        const isCollapsed = collapsed.has(key);
        const name = process.name || process.command;
        return (
          <tr key={key}>
            <DiagnosticsCell strong>
              <span
                className="flex min-w-0 items-center gap-1"
                style={{ paddingInlineStart: `${Math.min(process.depth, 7) * 12}px` }}
              >
                {process.childPids.length > 0 ? (
                  <Button
                    size="icon-micro"
                    variant="ghost-muted"
                    onClick={() => toggle(key)}
                    aria-expanded={!isCollapsed}
                    aria-label={isCollapsed ? gt`Expand ${{ name }}` : gt`Collapse ${{ name }}`}
                  >
                    {isCollapsed ? <ChevronRightIcon /> : <ChevronDownIcon />}
                  </Button>
                ) : (
                  <span aria-hidden className="size-5 shrink-0" />
                )}
                <ProcessName process={process} />
              </span>
            </DiagnosticsCell>
            <DiagnosticsCell>{categoryLabel(process.category, messages)}</DiagnosticsCell>
            <DiagnosticsCell numeric>{formatCpuPercent(process.cpuPercent)}%</DiagnosticsCell>
            <DiagnosticsCell numeric>{formatBytes(process.residentBytes)}</DiagnosticsCell>
            <DiagnosticsCell numeric>{formatRate(process.ioReadBytesPerSecond)}</DiagnosticsCell>
            <DiagnosticsCell numeric>{formatRate(process.ioWriteBytesPerSecond)}</DiagnosticsCell>
            <DiagnosticsCell numeric>{process.identity.pid}</DiagnosticsCell>
          </tr>
        );
      })}
    </DiagnosticsTable>
  );
}

function AttributionTable({
  entries,
}: {
  readonly entries: ReadonlyArray<ResourceAttributionEntry>;
}) {
  const gt = useGT();
  return (
    <DiagnosticsTable
      minWidth="min-w-140"
      empty={null}
      columns={[
        { key: "component", label: gt`Component` },
        { key: "operation", label: gt`Operation` },
        { key: "read", label: gt`Read`, numeric: true, width: "w-20" },
        { key: "write", label: gt`Write`, numeric: true, width: "w-20" },
        { key: "count", label: gt`Count`, numeric: true, width: "w-16" },
        { key: "time", label: gt`Time`, numeric: true, width: "w-16" },
      ]}
    >
      {entries.map((entry) => (
        <tr key={`${entry.component}:${entry.operation}`}>
          <DiagnosticsCell strong>{entry.component}</DiagnosticsCell>
          <DiagnosticsCell>{entry.operation}</DiagnosticsCell>
          <DiagnosticsCell numeric>{formatBytes(entry.logicalReadBytes)}</DiagnosticsCell>
          <DiagnosticsCell numeric>{formatBytes(entry.logicalWriteBytes)}</DiagnosticsCell>
          <DiagnosticsCell numeric>{entry.count.toLocaleString()}</DiagnosticsCell>
          <DiagnosticsCell numeric>
            {(entry.durationMs / 1_000).toFixed(2).replace(/\.0+$/, "")}s
          </DiagnosticsCell>
        </tr>
      ))}
    </DiagnosticsTable>
  );
}
