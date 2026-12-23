import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { resolveProviderInstanceDisplayName as agentName } from "@t3tools/client-runtime/state/provider-instance-display";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { resolveUsageAccess } from "@t3tools/client-runtime/state/usage-access";
import {
  AuthOrchestrationOperateScope,
  type EnvironmentId,
  type HostPressure,
  type HostPressureLevel,
  severeHostPressureKinds,
  type ThreadId,
  type ThreadProcessUsage,
  worstHostPressureLevel,
} from "@t3tools/contracts";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { Link } from "@tanstack/react-router";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import { AsyncResult, Atom } from "effect/reactivity";
import { msg, part, plural, T, useGT, useMessages } from "gt-react";
import {
  ChevronRightIcon,
  CircleCheckIcon,
  CopyIcon,
  FolderOpenIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { type ReactNode, useContext, useState } from "react";

import { APP_VERSION } from "../../branding";
import { useOpenInPreferredEditor } from "../../editorPreferences";
import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { useRelativeTimeState } from "../../hooks/useRelativeTimeState";
import { m as resolveMessage } from "../../i18n/messages";
import { formatBytes } from "../../lib/formatBytes";
import { cn } from "../../lib/utils";
import { ensureLocalApi } from "../../localApi";
import { useQuietThreadShells } from "../../state/entities";
import type { EnvironmentPresentation } from "../../state/environments";
import { orchestrationEnvironment } from "../../state/orchestration";
import { environmentHostPressureAtom } from "../../state/presentation";
import { useEnvironmentQuery } from "../../state/query";
import { EMPTY_SERVER_PROVIDERS, serverEnvironment } from "../../state/server";
import { environmentSession, readEnvironmentScope, useEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { buildThreadRouteParams } from "../../threadRoutes";
import { useForceStopThread } from "../chat/useForceStopThread";
import { RelativeTime } from "../RelativeTime";
import {
  kindExplanation as hostPressureExplanation,
  kindTitle as hostPressureTitle,
} from "../sidebar/SidebarHostPressureWarning";
import { ReconnectButton, WorkstationAwayReason } from "../WorkstationReconnect";
import { Button } from "../ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import { RefreshIcon } from "../ui/refresh-icon";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Skeleton } from "../ui/skeleton";
import { toastManager } from "../ui/toast";
import { DiagnosticsDetails } from "./DiagnosticsDetails";
import {
  type FailureGroup,
  groupFailures,
  type RunningProcess,
  runningProcesses,
  threadsThatMayHoldProcesses,
} from "./DiagnosticsSettings.logic";
import { formatCpuPercent } from "./ResourceTelemetryDiagnostics.logic";
import { SettingsEmpty } from "./SettingsEmpty";
import { SettingsGroup } from "./SettingsGroup";
import { useSettingsScope } from "./SettingsScopeContext";
import {
  SettingsPageContainer,
  SettingsSection,
  useSettingsSearchTargetId,
} from "./settingsLayout";
import { TelemetryExportSettings } from "./TelemetryExportSettings";

const VISIBLE_ROWS = 6;
const RECENT_FAILURE_MS = 60 * 60_000;

interface ProcessUsages {
  readonly usages: ReadonlyArray<ThreadProcessUsage>;
  readonly loaded: boolean;
}

const threadProcessUsagesAtom = Atom.family((key: string) => {
  const [environmentId, threadIds] = JSON.parse(key) as [EnvironmentId, ReadonlyArray<ThreadId>];
  return Atom.make((get): ProcessUsages => {
    const results = threadIds.map((threadId) =>
      get(orchestrationEnvironment.threadProcesses({ environmentId, input: { threadId } })),
    );
    return {
      usages: results.flatMap((result) => {
        const usage = AsyncResult.getOrElse(result, () => null);
        return usage === null ? [] : [usage];
      }),
      loaded: results.every((result) => result._tag !== "Initial"),
    };
  }).pipe(Atom.withLabel(`web-diagnostics-thread-processes:${key}`));
});

export function DiagnosticsSettingsPanel() {
  const { environment, environments } = useSettingsScope();
  // Pending actions belong to one workstation, so a scope switch starts fresh.
  if (environment) {
    return (
      <DiagnosticsAccess
        key={environment.environmentId}
        environmentId={environment.environmentId}
      />
    );
  }
  return (
    <SettingsPageContainer>
      {environments.map((away) => (
        <WorkstationAway key={away.environmentId} environment={away} />
      ))}
    </SettingsPageContainer>
  );
}

function WorkstationAway({ environment }: { readonly environment: EnvironmentPresentation }) {
  const gt = useGT();
  // The first attempt after opening the page usually succeeds within a moment.
  if (environment.connection.phase === "connecting") {
    return (
      <p role="status" className="px-3 text-sm text-muted-foreground sm:px-4">
        {gt`Connecting to ${{ environment: environment.label }}…`}
      </p>
    );
  }
  return (
    <VerdictHeader
      tone="warning"
      title={gt`${{ environment: environment.label }} is not connected`}
      detail={<WorkstationAwayReason environment={environment} />}
    >
      <ReconnectButton environment={environment} size="sm" variant="outline" />
    </VerdictHeader>
  );
}

function DiagnosticsAccess({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const m = useMessages();
  const { environment } = useSettingsScope();
  const session = useEnvironmentQuery(environmentSession.sessionStateAtom(environmentId), m);
  const access = resolveUsageAccess(
    {
      connectionPhase: environment?.connection.phase ?? "available",
      session: session.data,
      hasSessionError: session.error !== null,
    },
    m,
  );
  const deniesDiagnostics = session.data !== null && !access.canReadDiagnostics;
  return (
    <SettingsPageContainer>
      {access.canReadDiagnostics ? (
        <Diagnostics environmentId={environmentId} />
      ) : (
        <SettingsGroup>
          <SettingsEmpty
            role="status"
            title={access.isPending ? gt`Checking diagnostics access…` : access.error}
            description={
              deniesDiagnostics
                ? gt`Open z3code on that workstation, or pair again with permission to view diagnostics.`
                : undefined
            }
          />
        </SettingsGroup>
      )}
    </SettingsPageContainer>
  );
}

interface Problem {
  readonly key: string;
  readonly title: string;
  readonly detail: string;
  readonly action?: ReactNode;
}

function Diagnostics({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const m = useMessages();
  const registry = useContext(RegistryContext);
  const { environment } = useSettingsScope();
  const shells = useQuietThreadShells();
  const threads = threadsThatMayHoldProcesses(shells, environmentId);
  const threadIds = threads.map((thread) => thread.id).toSorted();
  const { usages, loaded: usagesLoaded } = useAtomValue(
    threadProcessUsagesAtom(JSON.stringify([environmentId, threadIds])),
  );
  const host = useEnvironmentQuery(
    serverEnvironment.liveHostResources({ environmentId, input: {} }),
    m,
  );
  const monitor = useEnvironmentQuery(
    serverEnvironment.processDiagnostics({ environmentId, input: {} }),
    m,
  );
  const traces = useEnvironmentQuery(
    serverEnvironment.traceDiagnostics({ environmentId, input: {} }),
    m,
  );
  const pressure = useAtomValue(environmentHostPressureAtom).get(environmentId);
  const providers =
    useAtomValue(serverEnvironment.providersValueAtom(environmentId)) ?? EMPTY_SERVER_PROVIDERS;

  const monitored =
    monitor.data !== null && Option.isNone(monitor.data.error) ? monitor.data : null;
  const processes = runningProcesses(usages, monitored?.processes ?? []);
  const failures = traces.data === null ? [] : groupFailures(traces.data);
  const refresh = () => {
    host.refresh();
    monitor.refresh();
    traces.refresh();
    for (const threadId of threadIds) {
      registry.refresh(
        orchestrationEnvironment.threadProcesses({ environmentId, input: { threadId } }),
      );
    }
  };

  const maintenanceLink = (
    <Button size="xs" variant="outline" render={<Link to="/settings/maintenance" />}>
      <T>Open Maintenance</T>
    </Button>
  );
  const problems: ReadonlyArray<Problem> = [
    ...(pressure === undefined ? [] : severeHostPressureKinds(pressure)).map((kind): Problem => ({
      key: `pressure:${kind}`,
      title: hostPressureTitle(gt, kind, null),
      detail: hostPressureExplanation(gt, kind, pressure ?? null),
      ...(kind === "memory" || kind === "disk" ? { action: maintenanceLink } : {}),
    })),
    ...providers
      .filter(
        (provider) =>
          provider.enabled &&
          provider.installed &&
          provider.status === "error" &&
          provider.awaitingFirstCheck !== true,
      )
      .map((provider): Problem => ({
        key: `provider:${provider.instanceId}`,
        title: gt`${{ agent: agentName(provider) }} cannot start`,
        detail: gt`New threads with it will fail until this is fixed.`,
        action: (
          <Button
            size="xs"
            variant="outline"
            render={
              <Link
                to="/settings/providers"
                search={{ environmentId, instanceId: provider.instanceId }}
              />
            }
          >
            <T>See why</T>
          </Button>
        ),
      })),
  ];
  const recentFailures = failures.filter(
    (failure) =>
      traces.data !== null &&
      DateTime.toEpochMillis(traces.data.readAt) - DateTime.toEpochMillis(failure.lastSeenAt) <
        RECENT_FAILURE_MS,
  ).length;
  const checking = traces.data === null && traces.error === null;

  return (
    <>
      <Verdict
        problems={problems}
        recentFailures={recentFailures}
        checking={checking}
        unread={traces.error !== null}
        checkedAt={traces.data?.readAt ?? null}
        refreshing={host.isPending || monitor.isPending || traces.isPending}
        onRefresh={refresh}
        report={() =>
          diagnosticsReport({
            serverVersion: environment?.serverConfig?.environment.serverVersion ?? null,
            platform: environment?.serverConfig?.environment.platform ?? null,
            pressure,
            host: host.data,
            monitorInstalled: monitored !== null,
            processes,
            failures,
          })
        }
      />
      <Numbers
        host={host.data}
        pressure={pressure}
        monitored={monitored}
        processCount={usagesLoaded || monitored !== null ? processes.length : null}
        conversationCount={
          new Set(processes.flatMap((entry) => (entry.threadId === null ? [] : [entry.threadId])))
            .size
        }
      />
      <SettingsSection title={gt`Running processes`}>
        <ProcessList
          environmentId={environmentId}
          processes={processes}
          titles={new Map(threads.map((thread) => [thread.id, thread.title]))}
          activeThreadIds={
            new Set(
              usages.filter((usage) => usage.state === "active").map((usage) => usage.threadId),
            )
          }
          loaded={usagesLoaded}
          unreadable={usages.some((usage) => usage.processCount === null)}
          onChanged={refresh}
        />
      </SettingsSection>
      <SettingsSection
        title={gt`Recent failures`}
        headerAction={<OpenLogsButton environmentId={environmentId} />}
      >
        <FailureList
          failures={failures}
          loading={checking}
          error={
            traces.error !== null
              ? gt`The log could not be read. Refresh to try again.`
              : traces.data !== null &&
                  Option.isSome(traces.data.error) &&
                  traces.data.error.value.kind === "trace-file-read-failed"
                ? gt`Part of the log could not be read, so some failures may be missing.`
                : null
          }
        />
      </SettingsSection>
      <TechnicalDetails environmentId={environmentId} settled={!checking && usagesLoaded} />
    </>
  );
}

function Verdict({
  problems,
  recentFailures,
  checking,
  unread,
  checkedAt,
  refreshing,
  onRefresh,
  report,
}: {
  readonly problems: ReadonlyArray<Problem>;
  readonly recentFailures: number;
  readonly checking: boolean;
  /** The log could not be read, so nothing is known about recent failures. */
  readonly unread: boolean;
  readonly checkedAt: DateTime.Utc | null;
  readonly refreshing: boolean;
  readonly onRefresh: () => void;
  readonly report: () => string;
}) {
  const gt = useGT();
  const { copyToClipboard, isCopied } = useCopyToClipboard({
    target: {
      target: "diagnostics report",
      failureMessage: msg("Couldn't copy the report to the clipboard."),
    },
  });
  const healthy = problems.length === 0;
  return (
    <section className="flex flex-col gap-4">
      <VerdictHeader
        tone={healthy && !unread ? "success" : "warning"}
        title={
          !healthy
            ? gt`${plural(
                { count: problems.length },
                {
                  one: part`${{ count: problems.length }} problem needs you`,
                  other: part`${{ count: problems.length }} problems need you`,
                },
              )}`
            : unread
              ? gt`The log could not be read`
              : recentFailures === 0
                ? gt`Everything is working`
                : gt`Nothing needs your attention`
        }
        detail={
          !healthy
            ? null
            : unread
              ? gt`Recent failures may be missing here. Refresh to try again.`
              : checking
                ? gt`Reading the log…`
                : recentFailures === 0
                  ? gt`Nothing failed in the last hour.`
                  : gt`${plural(
                      { count: recentFailures },
                      {
                        one: part`${{ count: recentFailures }} thing failed in the last hour. It is listed below.`,
                        other: part`${{ count: recentFailures }} things failed in the last hour. They are listed below.`,
                      },
                    )}`
        }
      >
        <div className="flex items-center gap-2">
          <CheckedAt checkedAt={checkedAt} />
          <SharedTooltipTrigger
            render={
              <Button
                size="icon-sm"
                variant="ghost-muted"
                aria-label={gt`Refresh diagnostics`}
                aria-disabled={refreshing}
                onClick={refreshing ? undefined : onRefresh}
              >
                <RefreshIcon refreshing={refreshing} />
              </Button>
            }
            label={gt`Refresh`}
          />
          <Button size="sm" variant="outline" onClick={() => copyToClipboard(report())}>
            <CopyIcon />
            {isCopied ? <T>Copied</T> : <T>Copy report</T>}
          </Button>
        </div>
      </VerdictHeader>
      {healthy ? null : (
        <ul className="m-0 flex list-none flex-col gap-4 px-3 py-0 sm:ps-12 sm:pe-4">
          {problems.map((problem) => (
            <li key={problem.key} className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1 basis-60 space-y-0.5">
                <p className="text-sm font-medium text-foreground">{problem.title}</p>
                <p className="max-w-2xl text-pretty text-xs text-muted-foreground">
                  {problem.detail}
                </p>
              </div>
              {problem.action}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function VerdictHeader({
  tone,
  title,
  detail,
  children,
}: {
  readonly tone: "success" | "warning";
  readonly title: string;
  readonly detail: ReactNode;
  readonly children: ReactNode;
}) {
  const Icon = tone === "success" ? CircleCheckIcon : TriangleAlertIcon;
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 px-3 sm:px-4">
      <div className="flex min-w-0 items-start gap-3" role="status">
        <Icon
          aria-hidden
          className={cn(
            "mt-1 size-5 shrink-0",
            tone === "success" ? "text-success-foreground" : "text-warning-foreground",
          )}
        />
        <div className="min-w-0 space-y-1">
          <h2 className="text-xl font-semibold text-foreground">{title}</h2>
          {detail === null ? null : <p className="text-sm text-muted-foreground">{detail}</p>}
        </div>
      </div>
      {children}
    </div>
  );
}

function CheckedAt({ checkedAt }: { readonly checkedAt: DateTime.Utc | null }) {
  const gt = useGT();
  const relative = useRelativeTimeState(checkedAt === null ? null : DateTime.formatIso(checkedAt));
  if (relative.status !== "relative") return null;
  return (
    <span className="text-xs text-secondary-label tabular-nums">
      {gt`Checked ${{ time: relative.label }}`}
    </span>
  );
}

const PRESSURE_TONE: Record<HostPressureLevel, string> = {
  none: "text-foreground",
  elevated: "text-warning-foreground",
  severe: "text-error-foreground",
};

function Numbers({
  host,
  pressure,
  monitored,
  processCount,
  conversationCount,
}: {
  readonly host: {
    readonly cpuUtilization: number | null;
    readonly cpuCount: number;
    readonly availableMemoryBytes: number;
    readonly totalMemoryBytes: number;
  } | null;
  readonly pressure: HostPressure | undefined;
  readonly monitored: {
    readonly totalCpuPercent: number;
    readonly totalRssBytes: number;
  } | null;
  readonly processCount: number | null;
  readonly conversationCount: number;
}) {
  const gt = useGT();
  const own = (value: string) => gt`z3code uses ${{ value }}`;
  return (
    <SettingsSection title={gt`Load`} hideTitle>
      <dl className="grid gap-x-6 gap-y-3 px-3 py-4 sm:grid-cols-3 sm:px-4">
        <Stat
          label={gt`CPU`}
          value={
            host === null || host.cpuUtilization === null
              ? null
              : `${Math.round(host.cpuUtilization * 100)}%`
          }
          detail={
            host === null
              ? null
              : monitored !== null
                ? own(
                    `${formatCpuPercent(monitored.totalCpuPercent / Math.max(1, host.cpuCount))}%`,
                  )
                : gt`${plural(
                    { count: host.cpuCount },
                    {
                      one: part`${{ count: host.cpuCount }} core`,
                      other: part`${{ count: host.cpuCount }} cores`,
                    },
                  )}`
          }
          tone={
            pressure === undefined
              ? "none"
              : worstHostPressureLevel({ ...pressure, memory: "none", disk: "none" })
          }
        />
        <Stat
          label={gt`Memory`}
          value={
            host === null ? null : formatBytes(host.totalMemoryBytes - host.availableMemoryBytes)
          }
          detail={
            host === null
              ? null
              : monitored !== null
                ? own(formatBytes(monitored.totalRssBytes))
                : gt`of ${{ total: formatBytes(host.totalMemoryBytes) }}`
          }
          tone={pressure?.memory ?? "none"}
        />
        <Stat
          label={gt`Processes`}
          value={processCount === null ? null : String(processCount)}
          detail={
            processCount === null
              ? null
              : gt`${plural(
                  { count: conversationCount },
                  {
                    one: part`in ${{ count: conversationCount }} thread`,
                    other: part`in ${{ count: conversationCount }} threads`,
                  },
                )}`
          }
        />
      </dl>
    </SettingsSection>
  );
}

function Stat({
  label,
  value,
  detail,
  tone = "none",
}: {
  readonly label: string;
  readonly value: string | null;
  readonly detail: string | null;
  readonly tone?: HostPressureLevel;
}) {
  return (
    <div className="grid min-w-0 grid-cols-[1fr_auto] items-baseline gap-x-3 sm:block">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd
        className={cn(
          "m-0 text-end text-xl font-semibold tabular-nums sm:mt-1 sm:text-start",
          PRESSURE_TONE[tone],
        )}
      >
        {value ?? <Skeleton className="h-7 w-16" />}
      </dd>
      <dd className="col-span-2 m-0 min-h-4 text-end text-xs text-secondary-label tabular-nums sm:mt-0.5 sm:text-start">
        {detail}
      </dd>
    </div>
  );
}

function ProcessList({
  environmentId,
  processes,
  titles,
  activeThreadIds,
  loaded,
  unreadable,
  onChanged,
}: {
  readonly environmentId: EnvironmentId;
  readonly processes: ReadonlyArray<RunningProcess>;
  readonly titles: ReadonlyMap<ThreadId, string>;
  readonly activeThreadIds: ReadonlySet<ThreadId>;
  readonly loaded: boolean;
  readonly unreadable: boolean;
  readonly onChanged: () => void;
}) {
  const gt = useGT();
  const [showAll, setShowAll] = useState(false);
  const stop = useStopProcess(environmentId, onChanged);
  if (processes.length === 0) {
    if (!loaded) return <ListSkeleton />;
    return (
      <ListMessage>
        {unreadable
          ? gt`Processes cannot be read on this system.`
          : gt`No agent is running right now.`}
      </ListMessage>
    );
  }
  const visible = showAll ? processes : processes.slice(0, VISIBLE_ROWS);
  return (
    <div className="py-1.5">
      <ul className="m-0 list-none p-0">
        {visible.map((process) => {
          const title =
            process.threadId === null ? null : (titles.get(process.threadId) ?? gt`Conversation`);
          const forced = stop.interrupted.has(process.key);
          return (
            <li
              key={process.key}
              className="flex min-h-11 items-center gap-x-4 px-3 py-1.5 sm:px-4"
              data-running-process={process.pid}
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm text-foreground">
                  {process.threadId === null || title === null ? (
                    process.name
                  ) : (
                    <Link
                      to="/$environmentId/$threadId"
                      params={buildThreadRouteParams(
                        scopeThreadRef(environmentId, process.threadId),
                      )}
                      className="rounded-sm underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                    >
                      {title}
                    </Link>
                  )}
                </p>
                <p className="flex min-w-0 items-baseline gap-2 text-xs text-muted-foreground">
                  {process.threadId === null ? (
                    <span className="truncate">
                      <T>Not part of a thread</T>
                    </span>
                  ) : process.command === null ? (
                    <span className="truncate">{process.name}</span>
                  ) : (
                    <SharedTooltipTrigger
                      render={<span className="truncate" />}
                      label={process.command}
                      variant="code"
                    >
                      {process.name}
                    </SharedTooltipTrigger>
                  )}
                  {process.threadId !== null && activeThreadIds.has(process.threadId) ? (
                    <span className="shrink-0 text-running">
                      <T context="process status">Working</T>
                    </span>
                  ) : null}
                </p>
              </div>
              {process.cpuPercent === null ? null : (
                <span className="shrink-0 text-end text-xs text-muted-foreground tabular-nums">
                  {gt`${{ percent: formatCpuPercent(process.cpuPercent) }}% CPU`}
                </span>
              )}
              {process.memoryBytes === null ? null : (
                <span className="w-16 shrink-0 text-end text-xs text-muted-foreground tabular-nums">
                  {formatBytes(process.memoryBytes)}
                </span>
              )}
              {stop.canStop(process) ? (
                <Button
                  size="xs"
                  variant="ghost"
                  disabled={stop.stoppingKey !== null}
                  aria-label={
                    forced
                      ? gt`Force stop ${{ name: process.name }} (pid ${{ pid: process.pid }})`
                      : gt`Stop ${{ name: process.name }} (pid ${{ pid: process.pid }})`
                  }
                  onClick={() => void stop.run(process, title)}
                >
                  {stop.stoppingKey === process.key ? (
                    <T>Stopping…</T>
                  ) : forced ? (
                    <T>Force stop</T>
                  ) : (
                    <T context="ends a process">Stop</T>
                  )}
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
      <ShowRest
        hidden={processes.length - visible.length}
        expanded={showAll}
        onShow={() => setShowAll(true)}
      />
    </div>
  );
}

/** Each kind of process ends its own way; the caller only sees one Stop. */
function useStopProcess(environmentId: EnvironmentId, onChanged: () => void) {
  const gt = useGT();
  const canSignal = useAtomValue(serverEnvironment.signalProcess.permissionAtom(environmentId));
  const canStopChild = useAtomValue(
    serverEnvironment.stopThreadProcess.permissionAtom(environmentId),
  );
  const signalProcess = useAtomCommand(serverEnvironment.signalProcess, { reportFailure: false });
  const stopChild = useAtomCommand(serverEnvironment.stopThreadProcess, { reportFailure: false });
  const { canForceStop, forceStopThread } = useForceStopThread(environmentId);
  const [stoppingKey, setStoppingKey] = useState<string | null>(null);
  // Processes that were asked to stop; one that is still here is offered a forced stop.
  const [interrupted, setInterrupted] = useState<ReadonlySet<string>>(() => new Set());

  const reportFailure = (result: Parameters<typeof squashAtomCommandFailure>[0]) => {
    const error = squashAtomCommandFailure(result);
    toastManager.add({
      type: "error",
      title: gt`Couldn't stop the process`,
      description: thrownErrorMessage(error, resolveMessage) ?? undefined,
    });
  };
  const confirmStop = (message: string, confirmLabel: string) =>
    ensureLocalApi()
      .dialogs.confirm(message, { variant: "destructive", confirmLabel })
      .catch(() => false);

  const canStop = ({ stop }: RunningProcess) =>
    stop === null
      ? false
      : stop.kind === "agent"
        ? canForceStop
        : stop.kind === "child"
          ? canStopChild
          : canSignal;

  const run = async (process: RunningProcess, title: string | null) => {
    const { stop } = process;
    if (stop === null || stoppingKey !== null) return;
    if (stop.kind === "agent") {
      const confirmed = await confirmStop(
        gt`Stop the agent in “${{ title: title ?? process.name }}”?\nWork in progress ends. The conversation stays, and your next message starts the agent again.`,
        gt({ context: "verb, stops a process" })`Stop`,
      );
      if (!confirmed) return;
      setStoppingKey(process.key);
      await forceStopThread(stop.threadId);
    } else if (stop.kind === "child") {
      setStoppingKey(process.key);
      const result = await stopChild({
        environmentId,
        input: { threadId: stop.threadId, pid: stop.pid, startTime: stop.startTime },
      });
      if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) reportFailure(result);
    } else {
      const force = interrupted.has(process.key);
      if (
        force &&
        !(await confirmStop(
          gt`Force stop ${{ name: process.name }}?\nIt ends at once and cannot save its work.`,
          gt`Force stop`,
        ))
      ) {
        return;
      }
      setStoppingKey(process.key);
      const result = await signalProcess({
        environmentId,
        input: {
          pid: stop.pid,
          startTimeMs: stop.startTimeMs,
          signal: force ? "SIGKILL" : "SIGINT",
        },
      });
      if (result._tag === "Failure") {
        if (!isAtomCommandInterrupted(result)) reportFailure(result);
      } else if (!result.value.signaled) {
        // The server refuses a pid that no longer names the listed process.
        toastManager.add({ type: "info", title: gt`The process already ended` });
      }
      setInterrupted((current) => new Set(current).add(process.key));
    }
    setStoppingKey(null);
    onChanged();
  };
  return { stoppingKey, interrupted, canStop, run };
}

function FailureList({
  failures,
  loading,
  error,
}: {
  readonly failures: ReadonlyArray<FailureGroup>;
  readonly loading: boolean;
  readonly error: string | null;
}) {
  const [showAll, setShowAll] = useState(false);
  if (loading) return <ListSkeleton />;
  const visible = showAll ? failures : failures.slice(0, VISIBLE_ROWS);
  return (
    <>
      {error === null ? null : <ListMessage>{error}</ListMessage>}
      {failures.length === 0 ? (
        error === null ? (
          <ListMessage>
            <T>Nothing has failed since the log began.</T>
          </ListMessage>
        ) : null
      ) : (
        <div className="py-1.5">
          <ul className="m-0 list-none p-0">
            {visible.map((failure) => (
              <FailureRow key={failure.key} failure={failure} />
            ))}
          </ul>
          <ShowRest
            hidden={failures.length - visible.length}
            expanded={showAll}
            onShow={() => setShowAll(true)}
          />
        </div>
      )}
    </>
  );
}

function FailureRow({ failure }: { readonly failure: FailureGroup }) {
  const gt = useGT();
  return (
    <li>
      <Collapsible>
        <CollapsibleTrigger className="group flex min-h-11 w-full items-center gap-3 px-3 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:px-4">
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium [overflow-wrap:anywhere] text-foreground">
              {failure.summary}
            </span>
            <span className="block truncate text-xs text-muted-foreground tabular-nums">
              <RelativeTime timestamp={DateTime.formatIso(failure.lastSeenAt)} />
              {failure.count > 1
                ? ` · ${gt`${plural(
                    { count: failure.count },
                    {
                      one: part`${{ count: failure.count }} time`,
                      other: part`${{ count: failure.count }} times`,
                    },
                  )}`}`
                : ""}
              {` · ${failure.operation}`}
            </span>
          </span>
          <ChevronRightIcon
            aria-hidden
            className="size-3.5 shrink-0 text-muted-foreground transition-transform duration-120 group-data-panel-open:rotate-90 motion-reduce:transition-none"
          />
        </CollapsibleTrigger>
        <CollapsiblePanel>
          <pre className="mx-3 mt-1 mb-3 max-h-64 overflow-auto rounded-md bg-muted p-3 font-mono text-xs whitespace-pre-wrap [overflow-wrap:anywhere] text-muted-foreground select-text sm:mx-4">
            {failure.cause}
          </pre>
        </CollapsiblePanel>
      </Collapsible>
    </li>
  );
}

function ShowRest({
  hidden,
  expanded,
  onShow,
}: {
  readonly hidden: number;
  readonly expanded: boolean;
  readonly onShow: () => void;
}) {
  const gt = useGT();
  if (expanded || hidden === 0) return null;
  return (
    <div className="px-1 pt-0.5 sm:px-2">
      <Button size="sm" variant="ghost-muted" onClick={onShow}>
        {gt`Show ${{ count: hidden }} more`}
      </Button>
    </div>
  );
}

function ListMessage({ children }: { readonly children: ReactNode }) {
  return (
    <p className="flex min-h-11 items-center px-3 py-2 text-sm text-muted-foreground sm:px-4">
      {children}
    </p>
  );
}

function ListSkeleton() {
  return (
    <div aria-hidden className="flex flex-col gap-4 px-3 py-4 sm:px-4">
      <Skeleton className="h-4 w-2/5" />
      <Skeleton className="h-4 w-3/5" />
      <Skeleton className="h-4 w-1/3" />
    </div>
  );
}

function OpenLogsButton({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const { environment } = useSettingsScope();
  const logsDirectoryPath = environment?.serverConfig?.observability?.logsDirectoryPath;
  const canOpenHostEditor = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const openInEditor = useOpenInPreferredEditor(
    environmentId,
    environment?.serverConfig?.availableEditors ?? [],
  );
  const [opening, setOpening] = useState(false);
  if (!logsDirectoryPath || !canOpenHostEditor) return null;
  const open = async () => {
    if (!readEnvironmentScope(environmentId, AuthOrchestrationOperateScope)) return;
    setOpening(true);
    const result = await openInEditor(logsDirectoryPath);
    setOpening(false);
    if (result._tag === "Success" || isAtomCommandInterrupted(result)) return;
    const error = squashAtomCommandFailure(result);
    toastManager.add({
      type: "error",
      title: gt`Couldn't open the logs folder`,
      description:
        error instanceof Error ? (thrownErrorMessage(error, resolveMessage) ?? error.message) : "",
    });
  };
  return (
    <Button size="xs" variant="ghost-muted" disabled={opening} onClick={() => void open()}>
      <FolderOpenIcon />
      <T>Open logs folder</T>
    </Button>
  );
}

/** Nothing in here is read until it is opened. */
function TechnicalDetails({
  environmentId,
  settled,
}: {
  readonly environmentId: EnvironmentId;
  /** The lists above have their first content, so a link into this fold can scroll to its row. */
  readonly settled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const searchTargetId = useSettingsSearchTargetId();
  const [seenTargetId, setSeenTargetId] = useState<string | null>(null);
  if (searchTargetId !== seenTargetId) {
    setSeenTargetId(searchTargetId);
    if (searchTargetId === "telemetry-export") setOpen(true);
  }
  // Later loads and closing the fold keep what was typed into the export form.
  const [exportShown, setExportShown] = useState(false);
  if (open && settled && !exportShown) setExportShown(true);
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger className="group flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:px-4">
        <T>Technical details</T>
        <ChevronRightIcon
          aria-hidden
          className="size-3.5 shrink-0 text-muted-foreground transition-transform duration-120 group-data-panel-open:rotate-90 motion-reduce:transition-none"
        />
      </CollapsibleTrigger>
      <CollapsiblePanel keepMounted={exportShown}>
        <div className="flex flex-col gap-8 pt-4">
          {exportShown ? <TelemetryExportSettings /> : null}
          {open ? <DiagnosticsDetails environmentId={environmentId} /> : null}
        </div>
      </CollapsiblePanel>
    </Collapsible>
  );
}

/** Pasted into bug reports, so it stays in English and leaves out titles, paths and addresses. */
function diagnosticsReport(input: {
  readonly serverVersion: string | null;
  readonly platform: { readonly os: string; readonly arch: string } | null;
  readonly pressure: HostPressure | undefined;
  readonly host: {
    readonly cpuUtilization: number | null;
    readonly cpuCount: number;
    readonly availableMemoryBytes: number;
    readonly totalMemoryBytes: number;
  } | null;
  readonly monitorInstalled: boolean;
  readonly processes: ReadonlyArray<RunningProcess>;
  readonly failures: ReadonlyArray<FailureGroup>;
}): string {
  const { host, platform, pressure } = input;
  return [
    `z3code ${APP_VERSION}, server ${input.serverVersion ?? "unknown"}`,
    platform === null ? "System: unknown" : `System: ${platform.os} ${platform.arch}`,
    ...(host === null
      ? []
      : [
          `CPU: ${host.cpuUtilization === null ? "unknown" : `${Math.round(host.cpuUtilization * 100)}%`} of ${host.cpuCount} cores`,
          `Memory: ${formatBytes(host.totalMemoryBytes - host.availableMemoryBytes)} of ${formatBytes(host.totalMemoryBytes)}`,
        ]),
    ...(pressure === undefined
      ? []
      : [
          `Pressure: memory ${pressure.memory}, cpu ${pressure.cpu}, disk reads ${pressure.io}, disk space ${pressure.disk}`,
        ]),
    `Resource monitor: ${input.monitorInstalled ? "running" : "not running"}`,
    "",
    `Processes: ${input.processes.length}`,
    ...input.processes.map(
      (process) =>
        `- ${process.name}${process.memoryBytes === null ? "" : `, ${formatBytes(process.memoryBytes)}`}`,
    ),
    "",
    `Failures: ${input.failures.length}`,
    ...input.failures.map(
      (failure) =>
        `- ${DateTime.formatIso(failure.lastSeenAt)} ${failure.operation} (${failure.count}): ${failure.summary}`,
    ),
  ].join("\n");
}
