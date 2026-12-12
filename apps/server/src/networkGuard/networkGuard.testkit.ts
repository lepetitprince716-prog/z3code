// @effect-diagnostics nodeBuiltinImport:off -- tests install the guard over Node's own resolver.
import * as NodeDns from "node:dns";
import * as NodeNet from "node:net";

import { installDirectHttpAgents } from "../outboundHttp.ts";
import { installNetworkGuard } from "./networkGuard.ts";

/** Every name that reached the stand-in resolver, so a test can tell that none was looked up. */
export const resolvedNames: Array<string> = [];

// Names under .test resolve to loopback, rogue.localhost to an address that is not loopback but
// never leaves the machine, and every other name fails.
const fakeAddress = (hostname: string) =>
  hostname === "localhost" || hostname.endsWith(".test")
    ? "127.0.0.1"
    : hostname === "rogue.localhost"
      ? "0.0.0.0"
      : undefined;

/**
 * Installs the guard in the test process, as the entry points do, over a stand-in resolver, so
 * no test sends a DNS query. Each test file runs in its own process.
 */
export const installGuardForTests = () => {
  process.getBuiltinModule("node:dns").lookup = ((hostname: string, ...rest: Array<any>) => {
    const callback = rest.at(-1);
    const all = typeof rest[0] === "object" && rest[0]?.all === true;
    if (NodeNet.isIP(hostname) === 0) resolvedNames.push(hostname);
    const address = NodeNet.isIP(hostname) === 0 ? fakeAddress(hostname) : hostname;
    process.nextTick(() => {
      if (address === undefined) {
        callback(
          Object.assign(new Error(`getaddrinfo ENOTFOUND ${hostname}`), { code: "ENOTFOUND" }),
        );
      } else {
        const family = NodeNet.isIP(address);
        if (all) callback(null, [{ address, family }]);
        else callback(null, address, family);
      }
    });
    return {};
  }) as unknown as typeof NodeDns.lookup;
  // As at server start: a proxy named in the environment would carry requests past the guard.
  installDirectHttpAgents();
  // Should a query slip past the guard, it goes to a closed loopback port instead of the network.
  NodeDns.setServers(["127.0.0.1:9"]);
  NodeDns.promises.setServers(["127.0.0.1:9"]);
  installNetworkGuard();
};

/** The `code` of an error or of the first cause or aggregated error that has one. */
export const codeOf = (error: unknown): unknown => {
  for (let current = error, depth = 0; current && depth < 5; depth += 1) {
    const value = current as { code?: unknown; cause?: unknown; errors?: Array<unknown> };
    if (value.code !== undefined) return value.code;
    current = value.cause ?? value.errors?.[0];
  }
  return undefined;
};

export const failure = (start: () => Promise<unknown>) =>
  start().then(
    () => {
      throw new Error("expected the attempt to fail");
    },
    (error: unknown) => error,
  );
