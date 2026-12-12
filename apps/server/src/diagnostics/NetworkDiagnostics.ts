import type { ServerNetworkDiagnosticsResult } from "@t3tools/contracts";
import * as Effect from "effect/Effect";

import { readAllowedHosts, readBytesSent, readRefusals } from "../networkGuard/networkGuard.ts";

export const readNetworkDiagnostics = Effect.fn("NetworkDiagnostics.readNetworkDiagnostics")(() =>
  Effect.sync((): ServerNetworkDiagnosticsResult => ({
    destinations: readAllowedHosts().map(({ host, sources }) => ({
      host,
      linked: sources.some((source) => source.startsWith("link:")),
      settings: sources.filter((source) => !source.startsWith("link:")),
    })),
    bytesSent: readBytesSent().total,
    refusals: readRefusals(),
  })),
);
