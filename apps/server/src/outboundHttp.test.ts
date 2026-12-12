// @effect-diagnostics nodeBuiltinImport:off - the test runs real loopback servers and child processes.
import * as NodeChildProcess from "node:child_process";
import * as NodeHttp2 from "node:http2";
import * as NodeNet from "node:net";
import * as NodeTls from "node:tls";
import { it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { FetchHttpClient, HttpClient } from "effect/http";
import * as Undici from "undici";
import { afterAll, afterEach, beforeAll, describe, expect } from "vite-plus/test";

import { ignoreMacosTypeOfServiceEinval, installDirectHttpAgents } from "./outboundHttp.ts";

// Non-secret, self-signed 127.0.0.1 certificate, valid until 2126; ALPN h2 requires TLS.
const TEST_KEY = `-----BEGIN PRIVATE KEY-----
MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQg3EwCztQysKTvzdcR
g0LWq+axzUd4tHi9PyMdqh7PlGShRANCAARfQpoLgv/tOsHWCLriDza7Ruaey2b7
mR/nS6mLu6W7+agkEqDm0mE3F/ngpPjL4Jj0IGadeMcKNKFRSBgiLdfn
-----END PRIVATE KEY-----
`;
const TEST_CERT = `-----BEGIN CERTIFICATE-----
MIIBsDCCAVagAwIBAgIUWbn2Wt5kTxii1UU57NJMt/wTaUgwCgYIKoZIzj0EAwIw
JDEiMCAGA1UEAwwZdDNjb2RlIG91dGJvdW5kIGh0dHAgdGVzdDAgFw0yNjEwMTEy
MjQyMzZaGA8yMTI2MDkxNzIyNDIzNlowJDEiMCAGA1UEAwwZdDNjb2RlIG91dGJv
dW5kIGh0dHAgdGVzdDBZMBMGByqGSM49AgEGCCqGSM49AwEHA0IABF9CmguC/+06
wdYIuuIPNrtG5p7LZvuZH+dLqYu7pbv5qCQSoObSYTcX+eCk+MvgmPQgZp14xwo0
oVFIGCIt1+ejZDBiMB0GA1UdDgQWBBSsekAc30Q/zdIE/tvVDQKJL5oiCDAfBgNV
HSMEGDAWgBSsekAc30Q/zdIE/tvVDQKJL5oiCDAPBgNVHRMBAf8EBTADAQH/MA8G
A1UdEQQIMAaHBH8AAAEwCgYIKoZIzj0EAwIDSAAwRQIgebUrkyP56242EJB7nCV7
A+Ke/q0rNPya3fjQa9O5B+kCIQC1SfmdNaFcNJ4JINlus4FfrRnfKiADS2MIJR9f
99BN0A==
-----END CERTIFICATE-----
`;

const server = NodeHttp2.createSecureServer(
  { allowHTTP1: true, key: TEST_KEY, cert: TEST_CERT },
  (request, response) => response.end(request.httpVersion),
);
let origin = "";
const defaultCaCertificates = NodeTls.getCACertificates("default");
const defaultDispatcher = Undici.getGlobalDispatcher();
const defaultAttemptTimeout = NodeNet.getDefaultAutoSelectFamilyAttemptTimeout();
// Namespace imports are read-only; the module objects take the restored agents.
const httpModules = [
  process.getBuiltinModule("node:http"),
  process.getBuiltinModule("node:https"),
] as const;
const defaultAgents = httpModules.map((module) => module.globalAgent);

beforeAll(async () => {
  NodeTls.setDefaultCACertificates([...defaultCaCertificates, TEST_CERT]);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `https://127.0.0.1:${(server.address() as NodeNet.AddressInfo).port}/`;
});

afterEach(() => {
  Undici.setGlobalDispatcher(defaultDispatcher);
  httpModules.forEach((module, index) => {
    module.globalAgent = defaultAgents[index]!;
  });
  NodeNet.setDefaultAutoSelectFamilyAttemptTimeout(defaultAttemptTimeout);
});

afterAll(async () => {
  NodeTls.setDefaultCACertificates(defaultCaCertificates);
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const versionViaGlobalDispatcher = async () => (await Undici.request(origin)).body.text();

const versionViaBuiltinFetch = () =>
  HttpClient.get(origin).pipe(
    Effect.flatMap((response) => response.text),
    Effect.provide(FetchHttpClient.layer),
  );

describe("installDirectHttpAgents", () => {
  it("makes the global dispatcher negotiate HTTP/1.1 and drops the env proxy agent", async () => {
    Undici.setGlobalDispatcher(new Undici.Agent());
    expect(await versionViaGlobalDispatcher()).toBe("2.0");

    installDirectHttpAgents();
    expect(await versionViaGlobalDispatcher()).toBe("1.1");

    Undici.setGlobalDispatcher(new Undici.EnvHttpProxyAgent());
    installDirectHttpAgents();
    expect(Undici.getGlobalDispatcher()).not.toBeInstanceOf(Undici.EnvHttpProxyAgent);
  });

  // Only bundled undici 8 (Node 26+) offers fetch h2 and can prove dispatcher replacement.
  it.effect.runIf(Number.parseInt(process.versions.undici ?? "", 10) >= 8)(
    "moves the built-in fetch off HTTP/2",
    () =>
      Effect.gen(function* () {
        expect(yield* versionViaBuiltinFetch()).toBe("2.0");
        installDirectHttpAgents();
        expect(yield* versionViaBuiltinFetch()).toBe("1.1");
      }),
  );

  it("keeps every server HTTP client off a proxy named in the environment", async () => {
    const seen: Array<string> = [];
    const proxy = NodeNet.createServer((socket) => {
      socket.once("data", (chunk) => {
        seen.push(chunk.toString("latin1").split("\r\n")[0]!);
        socket.end("HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
      });
      socket.on("error", () => {});
    });
    await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", resolve));
    const proxyUrl = `http://127.0.0.1:${(proxy.address() as NodeNet.AddressInfo).port}`;
    try {
      // Asynchronous, so this process keeps answering as the proxy while the child runs.
      const stdout = await new Promise<string>((resolve, reject) =>
        NodeChildProcess.execFile(
          process.execPath,
          ["--input-type=module", "--eval", PROXY_PROBE],
          {
            cwd: import.meta.dirname,
            encoding: "utf8",
            env: {
              PATH: process.env.PATH,
              HTTP_PROXY: proxyUrl,
              HTTPS_PROXY: proxyUrl,
              ALL_PROXY: proxyUrl,
              http_proxy: proxyUrl,
              https_proxy: proxyUrl,
              NODE_USE_ENV_PROXY: "1",
            },
          },
          (error, output) => (error ? reject(error) : resolve(output)),
        ),
      );
      expect(JSON.parse(stdout)).toEqual({
        fetch: "failed",
        http: "failed",
        https: "failed",
        serverHttpClient: "failed",
        childEnvironment: [proxyUrl, proxyUrl, proxyUrl, "1"],
      });
      expect(seen).toEqual([]);
    } finally {
      await new Promise<void>((resolve) => proxy.close(() => resolve()));
    }
  });
});

// Runs in a child that has the proxy variables. It refuses every name lookup, so a request that
// skips the proxy fails without leaving the machine, and one that takes it reaches the listener.
const PROXY_PROBE = `
import * as NodeChildProcess from "node:child_process";
import NodeDns from "node:dns";
import NodeHttp from "node:http";
import NodeHttps from "node:https";
import * as NodeNet from "node:net";
const lookup = NodeDns.lookup;
NodeDns.lookup = (hostname, ...rest) => {
  if (NodeNet.isIP(hostname) !== 0) return lookup.call(NodeDns, hostname, ...rest);
  process.nextTick(rest.at(-1), Object.assign(new Error("lookup refused"), { code: "ENOTFOUND" }));
  return {};
};
const { installDirectHttpAgents } = await import("./outboundHttp.ts");
const ServerHttpClient = await import("./serverHttpClient.ts");
const Effect = await import("effect/Effect");
const { HttpClient } = await import("effect/http");
installDirectHttpAgents();
const outcome = (promise) => promise.then(() => "answered", () => "failed");
const get = (module, url) =>
  new Promise((resolve, reject) => module.get(url, resolve).on("error", reject));
console.log(JSON.stringify({
  fetch: await outcome(fetch("http://target.invalid/fetch")),
  http: await outcome(get(NodeHttp, "http://target.invalid/http")),
  https: await outcome(get(NodeHttps, "https://target.invalid/https")),
  serverHttpClient: await outcome(
    Effect.runPromise(
      HttpClient.get("http://target.invalid/effect").pipe(Effect.provide(ServerHttpClient.layer)),
    ),
  ),
  childEnvironment: JSON.parse(
    NodeChildProcess.execFileSync(process.execPath, [
      "--print",
      "JSON.stringify([process.env.HTTP_PROXY, process.env.HTTPS_PROXY, process.env.ALL_PROXY, process.env.NODE_USE_ENV_PROXY])",
    ], { encoding: "utf8" }),
  ),
}));
`;

describe("ignoreMacosTypeOfServiceEinval", () => {
  const errnoError = (code: string) =>
    Object.assign(new Error(`setTypeOfService ${code}`), { code, syscall: "setTypeOfService" });

  it("swallows only an Error with code EINVAL on macOS", () => {
    let error: unknown = errnoError("EINVAL");
    const prototype = {
      setTypeOfService(this: NodeNet.Socket, _typeOfService: number): NodeNet.Socket {
        throw error;
      },
    };
    ignoreMacosTypeOfServiceEinval("darwin", prototype);

    const socket = new NodeNet.Socket();
    expect(prototype.setTypeOfService.call(socket, 0)).toBe(socket);

    error = errnoError("EPERM");
    expect(() => prototype.setTypeOfService.call(socket, 0)).toThrow(error);

    error = { code: "EINVAL" };
    expect(() => prototype.setTypeOfService.call(socket, 0)).toThrow();
  });
});
