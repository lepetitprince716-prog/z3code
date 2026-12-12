import type { DriveResult } from "./drive.ts";
import type { PacketCounts } from "./nft.ts";

export interface NamespaceEvidence {
  readonly packets: PacketCounts;
  readonly dnsQueries: ReadonlyArray<Record<string, unknown>>;
  readonly proxyConnections: ReadonlyArray<Record<string, unknown>>;
}

// The server's console logger writes "[12:00:00.000] ERROR (#42): message".
export const errorLogLines = (log: string) =>
  log.split("\n").filter((line) => /^\[[^\]]*\] (?:ERROR|FATAL) /.test(line));

const list = (title: string, lines: ReadonlyArray<string>) =>
  [title, ...lines.map((line) => `  ${line}`)].join("\n");

/** Every condition the run failed, each with the records that show it; empty when it passed. */
export const judge = (input: {
  readonly drive: DriveResult;
  readonly serverLog: string;
  readonly namespace?: NamespaceEvidence;
}): Array<string> => {
  const failures: Array<string> = [];
  for (const step of input.drive.steps) {
    if (!step.ok) failures.push(`Step "${step.name}" failed: ${step.error ?? "no error recorded"}`);
  }
  const refusals = input.drive.refusals;
  if (refusals && refusals.total > 0) {
    failures.push(
      list(
        `The guard refused ${refusals.total} connection(s); the most recent:`,
        refusals.recent.map(
          (refusal) =>
            `${refusal.protocol} ${refusal.host}${refusal.port === undefined ? "" : `:${refusal.port}`}` +
            (refusal.callSite ? ` from ${refusal.callSite}` : ""),
        ),
      ),
    );
  }
  const errors = errorLogLines(input.serverLog);
  if (errors.length > 0) {
    failures.push(list(`The server logged ${errors.length} error-level record(s):`, errors));
  }
  const exit = input.drive.exit;
  if (exit?.code !== 0) {
    failures.push(
      exit
        ? `The server did not exit normally: code ${exit.code}, signal ${exit.signal}`
        : "The server did not stop on SIGTERM and was killed",
    );
  }
  if (input.namespace) {
    const { packets, dnsQueries, proxyConnections } = input.namespace;
    if (packets.violations > 0) {
      failures.push(
        list(
          `${packets.violations} packet(s) left through the counting interface, to:`,
          packets.destinations,
        ),
      );
    }
    if (dnsQueries.length > 0) {
      failures.push(
        list(
          `The DNS sink received ${dnsQueries.length} query(ies):`,
          dnsQueries.map((query) => JSON.stringify(query)),
        ),
      );
    }
    if (proxyConnections.length > 0) {
      failures.push(
        list(
          `The proxy listener received ${proxyConnections.length} connection(s):`,
          proxyConnections.map((connection) => JSON.stringify(connection)),
        ),
      );
    }
  }
  return failures;
};
