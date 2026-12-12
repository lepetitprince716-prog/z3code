// @effect-diagnostics nodeBuiltinImport:off globalFetch:off -- the guard is tested against Node's own clients.
import * as NodeDgram from "node:dgram";
import * as NodeDns from "node:dns";
import * as NodeFS from "node:fs";
import * as NodeHttp from "node:http";
import * as NodeHttp2 from "node:http2";
import * as NodeHttps from "node:https";
import * as NodeNet from "node:net";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";
import * as NodeWorkerThreads from "node:worker_threads";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { afterAll, beforeAll, describe } from "vite-plus/test";

import { readNetworkDiagnostics } from "../diagnostics/NetworkDiagnostics.ts";
import { PeerLinks } from "../peer/PeerLinks.ts";
import { descriptorOf, layerLinkingEnvironment } from "../peer/PeerLinks.testkit.ts";
import * as ServerSettings from "../serverSettings.ts";
import {
  NETWORK_REFUSED,
  readAllowedHosts,
  readBytesSent,
  readRefusals,
  setAllowedHosts,
} from "./networkGuard.ts";
import { codeOf, failure, installGuardForTests, resolvedNames } from "./networkGuard.testkit.ts";

installGuardForTests();

// The guard judges a connection when it opens, so no test may reuse a kept-alive one.
const server = NodeHttp.createServer((_request, response) =>
  response.writeHead(200, { connection: "close" }).end("ok"),
);
const socketDirectory = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "guard-"));
const socketPath = NodePath.join(socketDirectory, "s.sock");
const unixServer = NodeHttp.createServer((_request, response) => response.end("unix"));
let port = 0;

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as NodeNet.AddressInfo).port;
  await new Promise<void>((resolve) => unixServer.listen(socketPath, resolve));
});

afterAll(async () => {
  for (const each of [server, unixServer]) {
    await new Promise<void>((resolve) => {
      each.close(() => resolve());
      each.closeAllConnections();
    });
  }
});

const text = async (url: string) => (await fetch(url)).text();
const get = (module: typeof NodeHttp | typeof NodeHttps, url: string) =>
  new Promise((resolve, reject) => module.get(url, resolve).on("error", reject));
const connected = (socket: NodeNet.Socket) =>
  new Promise((resolve, reject) => socket.on("connect", resolve).on("error", reject));

describe("connections the guard refuses before any name lookup", () => {
  it("keeps native DNS lookups out of Node diagnostic reports", () => {
    const { header } = process.report.getReport() as { header: object };
    expect("networkInterfaces" in header).toBe(false);
  });

  it.each([
    ["fetch", () => fetch("http://blocked.invalid/")],
    ["fetch over TLS", () => fetch("https://blocked.invalid/")],
    ["node:http", () => get(NodeHttp, "http://blocked.invalid/")],
    ["node:https", () => get(NodeHttps, "https://blocked.invalid/")],
    [
      "http2",
      () =>
        new Promise((resolve, reject) =>
          NodeHttp2.connect("https://blocked.invalid").on("connect", resolve).on("error", reject),
        ),
    ],
    ["net.connect", () => connected(NodeNet.connect(80, "blocked.invalid"))],
    [
      "net.createConnection",
      () => connected(NodeNet.createConnection({ host: "blocked.invalid", port: 80 })),
    ],
    [
      "net.Socket#connect",
      () => connected(new NodeNet.Socket().connect({ host: "blocked.invalid", port: 80 })),
    ],
    ["an address that is not loopback", () => fetch(`http://192.0.2.10:${port}/`)],
  ])("%s", async (_name, start) => {
    const error = await failure(start);
    expect(codeOf(error)).toBe(NETWORK_REFUSED);
    // Refused at the socket, so the lookup hook never saw the name.
    expect(readRefusals().recent.at(-1)?.protocol).toBe("tcp");
    expect(resolvedNames).not.toContain("blocked.invalid");
  });

  it("the global WebSocket, whose error event carries no code", async () => {
    const before = readRefusals().total;
    await failure(
      () =>
        new Promise((resolve, reject) => {
          const socket = new WebSocket("ws://blocked.invalid/");
          socket.addEventListener("open", resolve);
          socket.addEventListener("error", reject);
        }),
    );
    expect(readRefusals().total).toBe(before + 1);
    expect(readRefusals().recent.at(-1)?.host).toBe("blocked.invalid");
    expect(resolvedNames).not.toContain("blocked.invalid");
  });

  it("UDP to a host off the list, multicast and broadcast", async () => {
    const socket = NodeDgram.createSocket("udp4");
    try {
      const sent = await failure(
        () =>
          new Promise<void>((resolve, reject) =>
            socket.send("x", 9, "blocked.invalid", (error) => (error ? reject(error) : resolve())),
          ),
      );
      expect(codeOf(sent)).toBe(NETWORK_REFUSED);
      expect(readRefusals().recent.at(-1)?.protocol).toBe("udp");
      const connectedUdp = await failure(
        () =>
          new Promise((resolve, reject) => {
            socket.once("error", reject);
            socket.connect(9, "192.0.2.10", () => resolve(undefined));
          }),
      );
      expect(codeOf(connectedUdp)).toBe(NETWORK_REFUSED);
      expect(() => socket.addMembership("ff02::fb")).toThrow(
        expect.objectContaining({ code: NETWORK_REFUSED }),
      );
      expect(() => socket.setBroadcast(true)).toThrow(
        expect.objectContaining({ code: NETWORK_REFUSED }),
      );
    } finally {
      socket.close();
    }
  });

  it("direct DNS queries and lookups of names off the list", async () => {
    const callback = (start: (done: (error: unknown) => void) => void) =>
      failure(() => new Promise((_resolve, reject) => start(reject)));
    const errors = [
      await callback((done) => NodeDns.resolve4("blocked.invalid", done)),
      await callback((done) => new NodeDns.Resolver().resolveTxt("blocked.invalid", done)),
      await callback((done) => NodeDns.reverse("192.0.2.1", done)),
      await callback((done) => NodeDns.lookupService("127.0.0.1", 22, done)),
      await callback((done) => NodeDns.lookup("blocked.invalid", done)),
      await failure(() => NodeDns.promises.resolve("blocked.invalid")),
      await failure(() => new NodeDns.promises.Resolver().resolve6("blocked.invalid")),
      await failure(() => NodeDns.promises.lookup("blocked.invalid")),
      await failure(() => NodeUtil.promisify(NodeDns.lookup)("blocked.invalid")),
    ];
    expect(errors.map(codeOf)).toEqual(errors.map(() => NETWORK_REFUSED));
    expect(resolvedNames).not.toContain("blocked.invalid");
  });

  it("a localhost name that resolves to an address that is not loopback", async () => {
    expect(codeOf(await failure(() => fetch(`http://rogue.localhost:${port}/`)))).toBe(
      NETWORK_REFUSED,
    );
  });

  it("records each refusal with the call site that made it", async () => {
    const before = readRefusals().total;
    await failure(() => connected(NodeNet.connect(81, "blocked.invalid")));
    const refusals = readRefusals();
    expect(refusals.total).toBe(before + 1);
    expect(refusals.recent.at(-1)).toMatchObject({
      protocol: "tcp",
      host: "blocked.invalid",
      port: 81,
      callSite: expect.stringContaining("networkGuard.test.ts"),
    });
  });
});

describe("connections the guard lets through", () => {
  it("loopback addresses, localhost and unix sockets", async () => {
    expect(await text(`http://127.0.0.1:${port}/`)).toBe("ok");
    expect(await text(`http://localhost:${port}/`)).toBe("ok");
    const body = await new Promise<string>((resolve, reject) =>
      NodeHttp.get({ socketPath, path: "/" }, (response) => {
        let data = "";
        response.on("data", (chunk) => (data += chunk));
        response.on("end", () => resolve(data));
      }).on("error", reject),
    );
    expect(body).toBe("unix");
    expect(readBytesSent().byHost.size).toBe(0);
  });

  it("a listed host until its source drops it, counting the bytes sent to it", async () => {
    setAllowedHosts("test", [{ host: "Peer.TEST", source: "test setting" }]);
    expect(readAllowedHosts()).toEqual([{ host: "peer.test", sources: ["test setting"] }]);
    expect(await text(`http://peer.test:${port}/`)).toBe("ok");
    expect(readBytesSent().byHost.get("peer.test")).toBeGreaterThan(0);
    expect(readBytesSent().total).toBe(readBytesSent().byHost.get("peer.test"));

    setAllowedHosts("test", []);
    expect(codeOf(await failure(() => fetch(`http://peer.test:${port}/again`)))).toBe(
      NETWORK_REFUSED,
    );
  });

  it.live("permits an explicit link attempt only until pairing fails", () =>
    Effect.gen(function* () {
      const links = yield* PeerLinks;
      const host = "new-workstation.test";
      const url = `http://${host}:${port}`;
      yield* links.link({ url, pairingCode: "wrong", access: "auto" }).pipe(Effect.flip);
      expect(resolvedNames).toContain(host);
      expect(readAllowedHosts().some((entry) => entry.host === host)).toBe(false);
      const blocked = yield* Effect.promise(() => failure(() => text(url)));
      expect(codeOf(blocked)).toBe(NETWORK_REFUSED);
    }).pipe(Effect.provide(layerLinkingEnvironment(descriptorOf("home", "Home")))),
  );

  it.live("reports the current settings and links alongside the guard's traffic and refusals", () =>
    Effect.gen(function* () {
      const before = yield* readNetworkDiagnostics();
      expect(before.workstations).toEqual([{ origin: "https://workstation.test", name: "Lab" }]);
      const source = "textGenerators.notes.baseUrl";
      setAllowedHosts("test", [
        { host: "notes.test", source },
        { host: "notes.test", source: "link:notes" },
        { host: "desk.test", source: "link:desk" },
      ]);
      try {
        expect(yield* Effect.promise(() => text(`http://notes.test:${port}/`))).toBe("ok");
        expect(
          codeOf(yield* Effect.promise(() => failure(() => fetch(`http://blocked.test:${port}/`)))),
        ).toBe(NETWORK_REFUSED);
        const snapshot = yield* readNetworkDiagnostics();
        expect(snapshot.destinations).toEqual([
          { host: "notes.test", linked: true, settings: [source] },
          { host: "desk.test", linked: true, settings: [] },
        ]);
        expect(snapshot.bytesSent).toBeGreaterThan(before.bytesSent);
        expect(snapshot.refusals.total).toBe(before.refusals.total + 1);
        expect(snapshot.refusals.recent.at(-1)).toMatchObject({
          host: "blocked.test",
          protocol: "tcp",
          port,
        });
      } finally {
        setAllowedHosts("test", []);
      }
    }).pipe(
      Effect.provide(
        ServerSettings.layerTest({
          workstations: [{ origin: "https://workstation.test", name: "Lab" }],
        }),
      ),
    ),
  );
});

// Knows nothing of the guard. 0.0.0.0 is not loopback, yet without a guard the connection would
// stay on this machine and reach the test server.
const WORKER_BODY = `
const attempt = (host) =>
  new Promise((resolve) => {
    const socket = connect(workerData.port, host);
    socket.on("connect", () => {
      socket.destroy();
      resolve("connected");
    });
    socket.on("error", (error) => resolve(error.code));
  });
(async () => {
  parentPort.postMessage({
    elsewhere: await attempt("0.0.0.0"),
    loopback: await attempt("127.0.0.1"),
    excludeNetwork: process.report.excludeNetwork,
    execArgv: process.execArgv,
  });
})();
`;

describe("worker threads started after the guard", () => {
  const workerFile = NodePath.join(socketDirectory, "worker.mjs");
  NodeFS.writeFileSync(
    workerFile,
    `import { connect } from "node:net";\nimport { parentPort, workerData } from "node:worker_threads";\n${WORKER_BODY}`,
  );
  const evalSource = `const { connect } = require("node:net");\nconst { parentPort, workerData } = require("node:worker_threads");\n${WORKER_BODY}`;
  const run = (worker: NodeWorkerThreads.Worker) =>
    new Promise<{
      elsewhere: unknown;
      loopback: unknown;
      excludeNetwork: boolean;
      execArgv: Array<string>;
    }>((resolve, reject) => {
      worker.once("message", resolve).once("error", reject);
    }).finally(() => worker.terminate());

  it.each([
    ["a file worker", () => new NodeWorkerThreads.Worker(workerFile, { workerData: { port } })],
    [
      "an inline worker",
      () => new NodeWorkerThreads.Worker(evalSource, { eval: true, workerData: { port } }),
    ],
  ])("%s refuses what is not loopback and still reaches loopback", async (_name, start) => {
    const result = await run(start());
    expect(result.elsewhere).toBe(NETWORK_REFUSED);
    expect(result.loopback).toBe("connected");
    expect(result.excludeNetwork).toBe(true);
  });

  it("a file worker keeps the execArgv its caller passed", async () => {
    const result = await run(
      new NodeWorkerThreads.Worker(workerFile, {
        workerData: { port },
        execArgv: ["--no-warnings"],
      }),
    );
    expect(result.execArgv[0]).toBe("--no-warnings");
    expect(result.elsewhere).toBe(NETWORK_REFUSED);
  });
});
