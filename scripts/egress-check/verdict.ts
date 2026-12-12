import type { DriveResult } from "./drive.ts";
import type { PacketCounts } from "./nft.ts";

export interface NamespaceEvidence {
  readonly packets: PacketCounts;
  readonly dnsQueries: ReadonlyArray<Record<string, unknown>>;
  readonly proxyConnections: ReadonlyArray<Record<string, unknown>>;
}

/** What the self-test sends on purpose: documentation addresses and a reserved name only. */
export const SELF_TEST = {
  ipv4: "198.51.100.1",
  ipv6: "2001:db8::1",
  port: 9,
  name: "self-test.invalid",
} as const;

/** Each probe that missed what the self-test sent; empty when all three saw it. */
export const selfTestFailures = (evidence: NamespaceEvidence): Array<string> => [
  ...[SELF_TEST.ipv4, SELF_TEST.ipv6]
    .map((address) => `udp ${address} port ${SELF_TEST.port}`)
    .filter((destination) => !evidence.packets.destinations.includes(destination))
    .map(
      (destination) =>
        `The packet counter did not record ${destination}; it recorded ${evidence.packets.violations} packet(s) to: ${evidence.packets.destinations.join(", ") || "nothing"}`,
    ),
  ...(evidence.dnsQueries.some((query) => query.name === SELF_TEST.name)
    ? []
    : [
        `The DNS sink did not record ${SELF_TEST.name}; it recorded ${JSON.stringify(evidence.dnsQueries)}`,
      ]),
  ...(evidence.proxyConnections.length > 0
    ? []
    : ["The proxy listener recorded no connection although the proxy variables point at it"]),
];

// After SIGTERM the server's runtime interrupts its main fiber and exits 130 (Effect's
// defaultTeardown for an interruption nobody annotated), or 0 if main had already finished.
const NORMAL_EXIT_CODES = [0, 130];

// The server's console logger writes "[12:00:00.000] ERROR (#42): message".
const errorLogLines = (log: string) =>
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
  if (!exit) {
    failures.push("The server did not stop on SIGTERM and was killed");
  } else if (!exit.stopped) {
    failures.push(
      `The server exited before it was stopped: code ${exit.code}, signal ${exit.signal}`,
    );
  } else if (!NORMAL_EXIT_CODES.includes(exit.code ?? -1)) {
    failures.push(`The server did not exit normally: code ${exit.code}, signal ${exit.signal}`);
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
