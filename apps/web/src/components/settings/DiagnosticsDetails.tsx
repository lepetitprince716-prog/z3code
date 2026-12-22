import type { EnvironmentId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import { msg, useGT, useMessages } from "gt-react";
import { CopyIcon } from "lucide-react";

import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { RelativeTime } from "../RelativeTime";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { formatDiagnosticsDuration, shortenTraceId } from "./DiagnosticsSettings.logic";
import {
  DiagnosticsCell,
  DiagnosticsReading,
  DiagnosticsReadings,
  DiagnosticsTable,
} from "./DiagnosticsTable";
import { ResourceTelemetryDiagnostics } from "./ResourceTelemetryDiagnostics";
import { SettingsSection } from "./settingsLayout";

const formatCount = (value: number) => value.toLocaleString();

export function DiagnosticsDetails({ environmentId }: { readonly environmentId: EnvironmentId }) {
  return (
    <>
      <ResourceTelemetryDiagnostics environmentId={environmentId} />
      <TraceDetails environmentId={environmentId} />
    </>
  );
}

function TraceDetails({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const m = useMessages();
  const { data, error } = useEnvironmentQuery(
    serverEnvironment.traceDiagnostics({ environmentId, input: {} }),
    m,
  );
  if (data === null) {
    return error === null ? null : (
      <SettingsSection title={gt`Trace log`}>
        <p className="px-3 py-3 text-sm text-muted-foreground sm:px-4">{error}</p>
      </SettingsSection>
    );
  }
  return (
    <>
      <SettingsSection title={gt`Trace log`}>
        <DiagnosticsReadings>
          <DiagnosticsReading label={gt`Spans`}>{formatCount(data.recordCount)}</DiagnosticsReading>
          <DiagnosticsReading label={gt`Failed spans`}>
            {formatCount(data.failureCount)}
          </DiagnosticsReading>
          <DiagnosticsReading
            label={gt`Spans of ${{ duration: formatDiagnosticsDuration(data.slowSpanThresholdMs) }} or longer`}
          >
            {formatCount(data.slowSpanCount)}
          </DiagnosticsReading>
          <DiagnosticsReading label={gt`Unreadable lines`}>
            {formatCount(data.parseErrorCount)}
          </DiagnosticsReading>
          {Option.isSome(data.error) ? (
            <DiagnosticsReading label={gt`Read error`}>
              {data.error.value.message}
            </DiagnosticsReading>
          ) : null}
        </DiagnosticsReadings>
      </SettingsSection>

      <SettingsSection title={gt`Slowest spans`}>
        <DiagnosticsTable
          minWidth="min-w-140"
          empty={data.slowestSpans.length === 0 ? gt`No spans found.` : null}
          columns={[
            { key: "span", label: gt`Span` },
            { key: "duration", label: gt`Duration`, numeric: true, width: "w-24" },
            { key: "ended", label: gt`Ended`, numeric: true, width: "w-28" },
            { key: "trace", label: gt`Trace`, width: "w-44" },
          ]}
        >
          {data.slowestSpans.map((span) => (
            <tr key={`${span.traceId}:${span.spanId}`}>
              <DiagnosticsCell strong>{span.name}</DiagnosticsCell>
              <DiagnosticsCell numeric>
                {formatDiagnosticsDuration(span.durationMs)}
              </DiagnosticsCell>
              <DiagnosticsCell numeric>
                <RelativeTime timestamp={DateTime.formatIso(span.endedAt)} />
              </DiagnosticsCell>
              <DiagnosticsCell>
                <TraceId traceId={span.traceId} />
              </DiagnosticsCell>
            </tr>
          ))}
        </DiagnosticsTable>
      </SettingsSection>

      <SettingsSection title={gt`Span logs`}>
        <DiagnosticsTable
          minWidth="min-w-160"
          empty={
            data.latestWarningAndErrorLogs.length === 0
              ? gt`No warning or error span logs found.`
              : null
          }
          columns={[
            { key: "message", label: gt`Message` },
            { key: "level", label: gt`Level`, width: "w-20" },
            { key: "time", label: gt`Time`, numeric: true, width: "w-28" },
            { key: "trace", label: gt`Trace`, width: "w-44" },
          ]}
        >
          {data.latestWarningAndErrorLogs.map((event) => (
            <tr
              key={`${event.traceId}:${event.spanId}:${DateTime.formatIso(event.seenAt)}:${event.message}`}
            >
              <DiagnosticsCell strong>
                <span className="block whitespace-normal [overflow-wrap:anywhere]">
                  {event.message}
                </span>
                <span className="block truncate font-normal text-muted-foreground">
                  {event.spanName}
                </span>
              </DiagnosticsCell>
              <DiagnosticsCell>{event.level}</DiagnosticsCell>
              <DiagnosticsCell numeric>
                <RelativeTime timestamp={DateTime.formatIso(event.seenAt)} />
              </DiagnosticsCell>
              <DiagnosticsCell>
                <TraceId traceId={event.traceId} />
              </DiagnosticsCell>
            </tr>
          ))}
        </DiagnosticsTable>
      </SettingsSection>

      <SettingsSection title={gt`Most common spans`}>
        <DiagnosticsTable
          minWidth="min-w-120"
          empty={data.topSpansByCount.length === 0 ? gt`No spans found.` : null}
          columns={[
            { key: "span", label: gt`Span` },
            { key: "count", label: gt`Count`, numeric: true, width: "w-20" },
            { key: "failures", label: gt`Failures`, numeric: true, width: "w-20" },
            { key: "average", label: gt`Average`, numeric: true, width: "w-24" },
            { key: "max", label: gt`Max`, numeric: true, width: "w-24" },
          ]}
        >
          {data.topSpansByCount.map((span) => (
            <tr key={span.name}>
              <DiagnosticsCell strong>{span.name}</DiagnosticsCell>
              <DiagnosticsCell numeric>{formatCount(span.count)}</DiagnosticsCell>
              <DiagnosticsCell numeric>{formatCount(span.failureCount)}</DiagnosticsCell>
              <DiagnosticsCell numeric>
                {formatDiagnosticsDuration(span.averageDurationMs)}
              </DiagnosticsCell>
              <DiagnosticsCell numeric>
                {formatDiagnosticsDuration(span.maxDurationMs)}
              </DiagnosticsCell>
            </tr>
          ))}
        </DiagnosticsTable>
      </SettingsSection>
    </>
  );
}

function TraceId({ traceId }: { readonly traceId: string }) {
  const gt = useGT();
  const { copyToClipboard, isCopied } = useCopyToClipboard({
    target: {
      target: "trace ID",
      unavailableMessage: msg("Your browser blocked clipboard access."),
      failureMessage: msg("Failed to copy trace ID to the clipboard."),
    },
    timeout: 1_200,
  });
  return (
    <span className="flex min-w-0 items-center justify-between gap-1">
      <span className="min-w-0 truncate font-mono">{shortenTraceId(traceId)}</span>
      <SharedTooltipTrigger
        render={
          <Button
            size="icon-micro"
            variant="ghost-muted"
            aria-label={gt`Copy trace ID`}
            onClick={() => copyToClipboard(traceId)}
          >
            <CopyIcon />
          </Button>
        }
        label={isCopied ? gt`Copied` : gt`Copy trace ID`}
      />
    </span>
  );
}
