// @effect-diagnostics nodeBuiltinImport:off globalDate:off -- the guard hooks Node's own sockets before any other module loads.
import type * as NodeDgram from "node:dgram";
import type * as NodeNet from "node:net";
import type * as NodeWorkerThreads from "node:worker_threads";

/** The `code` of every error the guard ends a refused connection or query with. */
export const NETWORK_REFUSED = "ERR_NETWORK_REFUSED";

export interface AllowedHostEntry {
  readonly host: string;
  readonly source: string;
}

export interface AllowedHost {
  readonly host: string;
  readonly sources: ReadonlyArray<string>;
}

export interface Refusal {
  readonly time: number;
  readonly protocol: "tcp" | "udp" | "dns";
  readonly host: string;
  readonly port: number | undefined;
  /** The first stack frame outside the guard and Node's internals, when there is one. */
  readonly callSite: string | undefined;
}

export interface Refusals {
  readonly total: number;
  readonly recent: ReadonlyArray<Refusal>;
}

export interface BytesSent {
  readonly total: number;
  readonly byHost: ReadonlyMap<string, number>;
}

interface GuardApi {
  readonly setAllowedHosts: (group: string, entries: ReadonlyArray<AllowedHostEntry>) => void;
  readonly readAllowedHosts: () => ReadonlyArray<AllowedHost>;
  readonly readRefusals: () => Refusals;
  readonly readBytesSent: () => BytesSent;
}

const guardApi = () =>
  (globalThis as Record<symbol, GuardApi | undefined>)[Symbol.for("network-guard")];

/**
 * Hooks socket connection, UDP sockets and DNS in this thread and wraps `Worker` so every worker
 * thread installs the same guard before its own code runs. Synchronous and idempotent.
 */
export function installNetworkGuard(): void {
  // Workers run this function's source text, so its body must not reference anything outside it.
  const key = Symbol.for("network-guard");
  const scope = globalThis as unknown as Record<symbol, unknown>;
  if (scope[key] !== undefined) return;

  // Node reports reverse-resolve open sockets in libuv, outside the JavaScript DNS hooks.
  Object.assign(process.report, { excludeNetwork: true });

  const net = process.getBuiltinModule("node:net");
  const dns = process.getBuiltinModule("node:dns");
  const dgram = process.getBuiltinModule("node:dgram");
  const workerThreads = process.getBuiltinModule("node:worker_threads");
  const loopback = new net.BlockList();
  loopback.addSubnet("127.0.0.1", 8, "ipv4");
  loopback.addAddress("::1", "ipv6");

  const groups = new Map<string, ReadonlyArray<{ host: string; source: string }>>();
  let allowed = new Map<string, Array<string>>();
  const refusals: Array<{
    time: number;
    protocol: "tcp" | "udp" | "dns";
    host: string;
    port: number | undefined;
    callSite: string | undefined;
  }> = [];
  let refusedTotal = 0;
  const closedBytes = new Map<string, number>();
  const openSockets = new Map<NodeNet.Socket, string>();

  // Methods, not local functions: a bundler that keeps function names would add a helper call
  // for each named local function, and that helper does not exist inside a worker.
  const guard = {
    normalize(host: string) {
      const bare = host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
      return bare.toLowerCase().replace(/\.$/, "");
    },
    isLoopbackAddress(address: string) {
      const family = net.isIP(address);
      return family !== 0 && loopback.check(address, family === 4 ? "ipv4" : "ipv6");
    },
    isLocalName(host: string) {
      return host === "localhost" || host.endsWith(".localhost");
    },
    /** "loopback" and "listed" pass; a missing host is Node's default, localhost. */
    verdict(host: unknown) {
      if (host === undefined || host === null || host === "") return "loopback";
      const name = guard.normalize(String(host));
      if (guard.isLocalName(name) || guard.isLoopbackAddress(name)) return "loopback";
      return allowed.has(name) ? "listed" : "refused";
    },
    callSite(hook: Function) {
      const holder: { stack?: string } = {};
      const limit = Error.stackTraceLimit;
      Error.stackTraceLimit = 50;
      Error.captureStackTrace(holder, hook);
      Error.stackTraceLimit = limit;
      const frame = (holder.stack ?? "")
        .split("\n")
        .slice(1)
        .find((line) => !/[( ]node:/.test(line));
      return frame?.trim().replace(/^at /, "");
    },
    refuse(protocol: "tcp" | "udp" | "dns", host: unknown, port: unknown, hook: Function) {
      refusedTotal += 1;
      const target = `${String(host)}${port === undefined ? "" : `:${String(port)}`}`;
      refusals.push({
        time: Date.now(),
        protocol,
        host: String(host),
        port: port === undefined ? undefined : Number(port),
        callSite: guard.callSite(hook),
      });
      if (refusals.length > 200) refusals.shift();
      return Object.assign(
        new Error(`${target} is not loopback and not on this server's list of destinations`),
        { code: "ERR_NETWORK_REFUSED" },
      );
    },
    track(socket: NodeNet.Socket, host: string) {
      openSockets.set(socket, host);
      socket.once("close", () => {
        openSockets.delete(socket);
        closedBytes.set(host, (closedBytes.get(host) ?? 0) + socket.bytesWritten);
      });
    },
    lookupVerdict(hostname: unknown) {
      const name = guard.normalize(String(hostname ?? ""));
      if (net.isIP(name) !== 0 || allowed.has(name)) return "pass";
      return guard.isLocalName(name) ? "local" : "refused";
    },
  };

  const api = {
    setAllowedHosts(group: string, entries: ReadonlyArray<{ host: string; source: string }>) {
      if (entries.length === 0) groups.delete(group);
      else groups.set(group, entries);
      const next = new Map<string, Array<string>>();
      for (const list of groups.values()) {
        for (const entry of list) {
          const host = guard.normalize(entry.host);
          next.set(host, [...(next.get(host) ?? []), entry.source]);
        }
      }
      allowed = next;
    },
    readAllowedHosts() {
      return [...allowed].map(([host, sources]) => ({ host, sources: [...sources] }));
    },
    readRefusals() {
      return { total: refusedTotal, recent: refusals.map((refusal) => ({ ...refusal })) };
    },
    readBytesSent() {
      const byHost = new Map(closedBytes);
      for (const [socket, host] of openSockets) {
        byHost.set(host, (byHost.get(host) ?? 0) + socket.bytesWritten);
      }
      let total = 0;
      for (const bytes of byHost.values()) total += bytes;
      return { total, byHost };
    },
  };
  scope[key] = api;

  const connect = net.Socket.prototype.connect;
  const socketHooks = {
    connect(this: NodeNet.Socket, ...args: Array<any>) {
      const first = Array.isArray(args[0]) ? args[0][0] : args[0];
      let host: unknown;
      let port: unknown;
      if (first !== null && typeof first === "object") {
        // http.Agent passes `path: null` for TCP; only a non-empty path is a pipe or unix socket.
        if (typeof first.path === "string" && first.path !== "") {
          return Reflect.apply(connect, this, args);
        }
        host = first.host;
        port = first.port;
      } else if (typeof first === "string" && !/^\d+$/.test(first)) {
        return Reflect.apply(connect, this, args);
      } else {
        port = first;
        host = typeof args[1] === "string" ? args[1] : undefined;
      }
      const verdict = guard.verdict(host);
      if (verdict === "refused") {
        const error = guard.refuse("tcp", host, port, socketHooks.connect);
        process.nextTick(() => this.destroy(error));
        return this;
      }
      if (verdict === "listed") guard.track(this, guard.normalize(String(host)));
      return Reflect.apply(connect, this, args);
    },
  };
  net.Socket.prototype.connect = socketHooks.connect as typeof connect;

  const lookup = dns.lookup;
  const promisesLookup = dns.promises.lookup;
  const dnsHooks = {
    lookup(hostname: string, ...rest: Array<any>) {
      const callback = rest.at(-1);
      const verdict = guard.lookupVerdict(hostname);
      if (verdict === "pass") return Reflect.apply(lookup, dns, [hostname, ...rest]);
      if (verdict === "refused") {
        process.nextTick(callback, guard.refuse("dns", hostname, undefined, dnsHooks.lookup));
        return {};
      }
      return Reflect.apply(lookup, dns, [
        hostname,
        ...rest.slice(0, -1),
        (error: Error | null, address: any, family: unknown) => {
          if (error) return callback(error);
          const addresses = Array.isArray(address)
            ? address.map((entry) => entry.address)
            : [address];
          if (addresses.every((entry) => guard.isLoopbackAddress(entry))) {
            return callback(null, address, family);
          }
          callback(guard.refuse("dns", hostname, undefined, dnsHooks.lookup));
        },
      ]);
    },
    promisesLookup(hostname: string, options?: any) {
      const verdict = guard.lookupVerdict(hostname);
      if (verdict === "pass")
        return Reflect.apply(promisesLookup, dns.promises, [hostname, options]);
      if (verdict === "refused") {
        return Promise.reject(guard.refuse("dns", hostname, undefined, dnsHooks.promisesLookup));
      }
      return Reflect.apply(promisesLookup, dns.promises, [hostname, options]).then(
        (result: any) => {
          const addresses = Array.isArray(result) ? result : [result];
          if (addresses.every((entry) => guard.isLoopbackAddress(entry.address))) return result;
          throw guard.refuse("dns", hostname, undefined, dnsHooks.promisesLookup);
        },
      );
    },
    refuseQueries(target: Record<string, unknown>, promised: boolean) {
      for (const name of Object.getOwnPropertyNames(target)) {
        if (typeof target[name] !== "function") continue;
        if (!name.startsWith("resolve") && name !== "reverse" && name !== "lookupService") continue;
        const hooks = {
          query(host: unknown, ...rest: Array<unknown>) {
            const error = guard.refuse("dns", host, undefined, hooks.query);
            if (promised) return Promise.reject(error);
            process.nextTick(
              rest.findLast((value) => typeof value === "function") as () => void,
              error,
            );
            return {};
          },
        };
        target[name] = hooks.query;
      }
    },
  };
  Object.defineProperty(dnsHooks.lookup, Symbol.for("nodejs.util.promisify.custom"), {
    value: dnsHooks.promisesLookup,
  });
  dns.lookup = dnsHooks.lookup as typeof lookup;
  dns.promises.lookup = dnsHooks.promisesLookup as typeof promisesLookup;
  dnsHooks.refuseQueries(dns as unknown as Record<string, unknown>, false);
  dnsHooks.refuseQueries(dns.Resolver.prototype as unknown as Record<string, unknown>, false);
  dnsHooks.refuseQueries(dns.promises as unknown as Record<string, unknown>, true);
  dnsHooks.refuseQueries(
    dns.promises.Resolver.prototype as unknown as Record<string, unknown>,
    true,
  );

  const udp = dgram.Socket.prototype;
  const send = udp.send;
  const udpConnect = udp.connect;
  const { addMembership, addSourceSpecificMembership, setBroadcast } = udp;
  const udpHooks = {
    send(this: NodeDgram.Socket, ...args: Array<any>) {
      // send(message[, offset, length][, port][, address][, callback]); the message may be a string.
      const address = args.slice(1).find((value) => typeof value === "string");
      if (guard.verdict(address) !== "refused") return Reflect.apply(send, this, args);
      const port = args.slice(1).findLast((value) => typeof value === "number");
      const error = guard.refuse("udp", address, port, udpHooks.send);
      const callback = args.findLast((value) => typeof value === "function");
      process.nextTick(() => (callback ? callback(error) : this.emit("error", error)));
    },
    connect(this: NodeDgram.Socket, ...args: Array<any>) {
      const address = typeof args[1] === "string" ? args[1] : undefined;
      if (guard.verdict(address) !== "refused") return Reflect.apply(udpConnect, this, args);
      const error = guard.refuse("udp", address, args[0], udpHooks.connect);
      process.nextTick(() => this.emit("error", error));
    },
    addMembership(this: NodeDgram.Socket, group: string, ...rest: Array<any>) {
      if (guard.verdict(group) === "refused") {
        throw guard.refuse("udp", group, undefined, udpHooks.addMembership);
      }
      return Reflect.apply(addMembership, this, [group, ...rest]);
    },
    addSourceSpecificMembership(
      this: NodeDgram.Socket,
      source: string,
      group: string,
      ...rest: Array<any>
    ) {
      if (guard.verdict(group) === "refused") {
        throw guard.refuse("udp", group, undefined, udpHooks.addSourceSpecificMembership);
      }
      return Reflect.apply(addSourceSpecificMembership, this, [source, group, ...rest]);
    },
    setBroadcast(this: NodeDgram.Socket, flag: boolean) {
      if (flag) throw guard.refuse("udp", "broadcast", undefined, udpHooks.setBroadcast);
      return setBroadcast.call(this, flag);
    },
  };
  udp.send = udpHooks.send as typeof send;
  udp.connect = udpHooks.connect as typeof udpConnect;
  udp.addMembership = udpHooks.addMembership;
  udp.addSourceSpecificMembership = udpHooks.addSourceSpecificMembership;
  udp.setBroadcast = udpHooks.setBroadcast;

  // Inline workers do not run --import, so they get the source in front of their own.
  const source = `(${installNetworkGuard.toString()})();\n`;
  const preload = `data:text/javascript,${encodeURIComponent(source)}`;
  const Worker = workerThreads.Worker;
  workerThreads.Worker = class extends Worker {
    constructor(filename: string | URL, options: NodeWorkerThreads.WorkerOptions = {}) {
      if (options.eval) super(`${source}${String(filename)}`, options);
      else {
        super(filename, {
          ...options,
          execArgv: [...(options.execArgv ?? process.execArgv), "--import", preload],
        });
      }
    }
  };
  process.getBuiltinModule("node:module").syncBuiltinESMExports();
}

/** Replaces one source's hosts on the list; the guard lets connections to listed hosts through. */
export function setAllowedHosts(group: string, entries: ReadonlyArray<AllowedHostEntry>): void {
  guardApi()?.setAllowedHosts(group, entries);
}

export function readAllowedHosts(): ReadonlyArray<AllowedHost> {
  return guardApi()?.readAllowedHosts() ?? [];
}

export function readRefusals(): Refusals {
  return guardApi()?.readRefusals() ?? { total: 0, recent: [] };
}

/** Bytes written to listed hosts that are not loopback, open connections included. */
export function readBytesSent(): BytesSent {
  return guardApi()?.readBytesSent() ?? { total: 0, byHost: new Map() };
}
