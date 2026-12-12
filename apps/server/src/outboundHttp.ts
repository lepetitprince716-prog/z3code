// @effect-diagnostics-next-line nodeBuiltinImport:off -- Node's global agents sit below the Effect client.
import type * as NodeHttp from "node:http";
import * as NodeModule from "node:module";
import * as NodeNet from "node:net";

import type * as Undici from "undici";

// undici is external to the CLI bundle; Node single-executables can load it from disk only with require.
const requireExternal = NodeModule.createRequire(import.meta.url);
const loadUndici = () => requireExternal("undici") as typeof Undici;

/**
 * Replaces the agents behind `fetch`, `node:http` and `node:https` with ones that never read
 * proxy settings, which --use-env-proxy and NODE_USE_ENV_PROXY would otherwise apply to the
 * server's own requests. Programs the server starts still inherit the variables.
 */
export function installDirectHttpAgents(): void {
  const undici = loadUndici();
  // HTTP/1.1 avoids uncaught idle-timeout errors on h2 streams (https://github.com/nodejs/undici/issues/5936).
  undici.setGlobalDispatcher(new undici.Agent({ allowH2: false }));
  // Node's own global agent options; namespace imports cannot be assigned to.
  for (const name of ["node:http", "node:https"]) {
    const module = requireExternal(name) as typeof NodeHttp;
    module.globalAgent = new module.Agent({ keepAlive: true, scheduling: "lifo", timeout: 5_000 });
  }
}

// @types/node does not declare setTypeOfService yet.
type TypeOfServiceSocket = {
  setTypeOfService?: (this: NodeNet.Socket, typeOfService: number) => NodeNet.Socket;
};

// Bundled undici calls this from a socket callback without catching. On macOS,
// EINVAL after a peer reset must not exit the server over an optional QoS hint.
export function ignoreMacosTypeOfServiceEinval(
  // oxlint-disable-next-line t3code/no-global-process-runtime -- Runs before ACP dispatch without loading the Effect graph.
  platform = process.platform,
  socketPrototype: TypeOfServiceSocket = NodeNet.Socket.prototype as TypeOfServiceSocket,
): void {
  if (platform !== "darwin") return;
  const setTypeOfService = socketPrototype.setTypeOfService;
  if (typeof setTypeOfService !== "function") return;
  socketPrototype.setTypeOfService = function (...args) {
    try {
      return setTypeOfService.apply(this, args);
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "EINVAL") return this;
      throw error;
    }
  };
}

/**
 * Node's 250 ms Happy Eyeballs attempt timeout abandons a working-but-slow IPv4
 * connect when IPv6 is advertised but unroutable, which broke the ACP registry
 * fetch. A larger `--network-family-autoselection-attempt-timeout` still wins.
 */
export function extendConnectionAttemptTimeout(): void {
  NodeNet.setDefaultAutoSelectFamilyAttemptTimeout(
    Math.max(NodeNet.getDefaultAutoSelectFamilyAttemptTimeout(), 1_000),
  );
}
