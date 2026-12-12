import { describe, expect, it } from "vite-plus/test";

import type { DriveResult } from "./drive.ts";
import { judge } from "./verdict.ts";

const passing: DriveResult = {
  steps: [{ name: "start the built server", ok: true }],
  serverLog: "server.log",
  refusals: { total: 0, recent: [] },
  exit: { code: 0, signal: null },
};

describe("judge", () => {
  it("passes a clean run; the kernel's own ICMPv6 is not judged", () => {
    expect(
      judge({
        drive: passing,
        serverLog: "[12:00:00.000] INFO (#1): ready\n[12:00:01.000] WARN (#2): slow\n",
        namespace: {
          packets: { violations: 0, kernelIcmpv6: 3, destinations: [] },
          dnsQueries: [],
          proxyConnections: [],
        },
      }),
    ).toEqual([]);
  });

  it("names every failed condition with the records behind it", () => {
    expect(
      judge({
        drive: {
          ...passing,
          steps: [{ name: "run one turn", ok: false, error: "timed out after 45 s" }],
          refusals: {
            total: 1,
            recent: [
              { time: 0, protocol: "tcp", host: "198.51.100.7", port: 443, callSite: "at f (x:1)" },
            ],
          },
          exit: { code: 1, signal: null },
        },
        serverLog: "[12:00:00.000] ERROR (#9): boom\nnot a record: ERROR in prose\n",
        namespace: {
          packets: { violations: 2, kernelIcmpv6: 0, destinations: ["udp 198.51.100.7 port 53"] },
          dnsQueries: [{ transport: "udp", name: "probe.invalid", type: 1 }],
          proxyConnections: [{ lines: ["CONNECT probe.invalid:443 HTTP/1.1"] }],
        },
      }),
    ).toEqual([
      'Step "run one turn" failed: timed out after 45 s',
      "The guard refused 1 connection(s); the most recent:\n  tcp 198.51.100.7:443 from at f (x:1)",
      "The server logged 1 error-level record(s):\n  [12:00:00.000] ERROR (#9): boom",
      "The server did not exit normally: code 1, signal null",
      "2 packet(s) left through the counting interface, to:\n  udp 198.51.100.7 port 53",
      'The DNS sink received 1 query(ies):\n  {"transport":"udp","name":"probe.invalid","type":1}',
      'The proxy listener received 1 connection(s):\n  {"lines":["CONNECT probe.invalid:443 HTTP/1.1"]}',
    ]);
  });

  it("fails a server that had to be killed", () => {
    const { exit: _, ...killed } = passing;
    expect(judge({ drive: killed, serverLog: "" })).toEqual([
      "The server did not stop on SIGTERM and was killed",
    ]);
  });
});
