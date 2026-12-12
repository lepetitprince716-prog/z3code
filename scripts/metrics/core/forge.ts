// An HTTPS Git remote for the server metrics soak, served on loopback.
// @effect-diagnostics nodeBuiltinImport:off - NodeHttpServer takes a node:http2 server; the proxy is raw.
import * as NodeHttp from "node:http";
import * as NodeHttp2 from "node:http2";
import * as NodeNet from "node:net";

import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import { HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http";

import { run, ScenarioError } from "../../scenarios/shell.ts";

const OWNER = "bench";
const REPO = "project";
// The origin reaches this hostname through the loopback proxy.
const HOST = "bench.test";

/** Serves the fake host until the scope closes. */
export const serveFakeGitHub = Effect.fn("serverMetrics.serveFakeGitHub")(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const dir = yield* fs.makeTempDirectoryScoped({ prefix: "t3-server-metrics-forge-" });
  const keyFile = path.join(dir, "key.pem");
  const certFile = path.join(dir, "cert.pem");
  yield* run("openssl", [
    "req",
    "-x509",
    "-newkey",
    "ec",
    "-pkeyopt",
    "ec_paramgen_curve:prime256v1",
    "-nodes",
    "-days",
    "2",
    "-subj",
    `/CN=${HOST}`,
    "-addext",
    `subjectAltName=DNS:${HOST}`,
    "-keyout",
    keyFile,
    "-out",
    certFile,
  ]);
  const bare = path.join(dir, `${REPO}.git`);
  yield* run("git", ["init", "-q", "--bare", bare]);
  const host = HOST;
  let fetches = 0;

  const serveGit = Effect.fn("serverMetrics.fakeGitHub.git")(function* (relative: string) {
    if (relative.split("/").includes("..")) return HttpServerResponse.empty({ status: 404 });
    const file = path.join(bare, relative);
    const body = yield* fs.readFile(file).pipe(Effect.option);
    return body._tag === "Some"
      ? HttpServerResponse.uint8Array(body.value, { contentType: "application/octet-stream" })
      : HttpServerResponse.empty({ status: 404 });
  });

  const app = Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const url = new URL(request.url, "https://127.0.0.1");
    const gitPrefix = `/${OWNER}/${REPO}.git/`;
    if (!url.pathname.startsWith(gitPrefix)) return HttpServerResponse.empty({ status: 404 });
    const relative = url.pathname.slice(gitPrefix.length);
    const response = yield* serveGit(relative);
    if (relative === "info/refs" && response.status === 200) fetches++;
    return response;
  }).pipe(Effect.orElseSucceed(() => HttpServerResponse.empty({ status: 500 })));

  const key = yield* fs.readFileString(keyFile);
  const cert = yield* fs.readFileString(certFile);
  const context = yield* Layer.build(
    NodeHttpServer.layer(() => NodeHttp2.createSecureServer({ key, cert, allowHTTP1: true }), {
      port: 0,
      host: "127.0.0.1",
    }),
  );
  const port = yield* Effect.gen(function* () {
    yield* HttpServer.serveEffect(Effect.interruptible(app));
    const { address } = yield* HttpServer.HttpServer;
    return address._tag === "UnixPathAddress" ? 0 : address.port;
  }).pipe(Effect.provide(context));
  // Tunnels only the fake host, so nothing the server sends through it reaches the internet.
  const tunnels = new Set<NodeNet.Socket>();
  const proxy = NodeHttp.createServer((_request, response) => {
    response.writeHead(405).end();
  });
  proxy.on("connect", (request: NodeHttp.IncomingMessage, client: NodeNet.Socket) => {
    if (request.url !== `${HOST}:443`) {
      // A refused client may reset before the 403 lands; unhandled, that crashes the harness.
      client.on("error", () => client.destroy());
      client.end("HTTP/1.1 403 Forbidden\r\n\r\n");
      return;
    }
    const upstream = NodeNet.connect(port, "127.0.0.1", () => {
      client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      upstream.pipe(client);
      client.pipe(upstream);
    });
    for (const socket of [client, upstream]) {
      tunnels.add(socket);
      socket.on("close", () => tunnels.delete(socket));
      socket.on("error", () => {
        client.destroy();
        upstream.destroy();
      });
    }
  });
  const proxyPort = yield* Effect.acquireRelease(
    Effect.callback<number, ScenarioError>((resume) => {
      proxy.once("error", (error) =>
        resume(
          Effect.fail(new ScenarioError({ message: `the fake GitHub proxy: ${error.message}` })),
        ),
      );
      proxy.listen(0, "127.0.0.1", () => {
        const address = proxy.address();
        resume(Effect.succeed(typeof address === "object" && address !== null ? address.port : 0));
      });
    }),
    () =>
      Effect.callback<void>((resume) => {
        for (const socket of tunnels) socket.destroy();
        proxy.closeAllConnections();
        proxy.close(() => resume(Effect.void));
      }),
  );
  const proxyUrl = `http://127.0.0.1:${proxyPort}`;

  /** Publishes the project to the fake remote and checks out a feature branch. */
  const setupProject = Effect.fn("serverMetrics.fakeGitHub.setupProject")(function* (
    project: string,
  ) {
    const git = (args: ReadonlyArray<string>) => run("git", args, { cwd: project });
    yield* git(["switch", "-q", "-c", "bench/feature"]);
    yield* fs.writeFileString(path.join(project, "FEATURE.md"), "# feature\n");
    yield* git(["add", "."]);
    yield* git([
      "-c",
      "user.email=bench@example.com",
      "-c",
      "user.name=bench",
      "commit",
      "-qm",
      "feature",
    ]);
    yield* git(["push", "-q", bare, "main", "bench/feature"]);
    yield* run("git", ["--git-dir", bare, "update-server-info"]);
    yield* git(["remote", "add", "origin", `https://${host}/${OWNER}/${REPO}.git`]);
    yield* git(["config", "http.sslCAInfo", certFile]);
    yield* git(["config", "http.proxy", proxyUrl]);
    // A developer's NO_PROXY could send this past the proxy, which is the only route to the host.
    const hostEnvironment = yield* HostProcess.Environment;
    yield* run("git", ["fetch", "-q", "origin"], {
      cwd: project,
      env: {
        ...Object.fromEntries(
          Object.entries(hostEnvironment).filter(
            (entry): entry is [string, string] => entry[1] !== undefined,
          ),
        ),
        NO_PROXY: "",
        no_proxy: "",
        GIT_SSL_CAINFO: certFile,
      },
    });
    yield* git(["branch", "-q", "--set-upstream-to", "origin/bench/feature"]);
    const main = yield* git(["rev-parse", "main"]);
    fetches = 0;
    publishedMain = main.stdout.trim();
  });

  let pushes = 0;
  /** Lands a commit on the remote's main, so the server's next fetch transfers something. */
  const advanceRemote = Effect.gen(function* () {
    const git = (args: ReadonlyArray<string>) => run("git", ["--git-dir", bare, ...args]);
    const commit = (yield* git([
      "-c",
      "user.email=bench@example.com",
      "-c",
      "user.name=bench",
      "commit-tree",
      "main^{tree}",
      "-p",
      "main",
      "-m",
      `upstream ${++pushes}`,
    ])).stdout.trim();
    yield* git(["update-ref", "refs/heads/main", commit]);
    yield* git(["update-server-info"]);
  });

  let publishedMain: string | undefined;
  let fetchedPush = false;

  return {
    host,
    env: {
      NODE_EXTRA_CA_CERTS: certFile,
      // Overrides a developer's own GIT_SSL_CAINFO, which would win over the repository's setting.
      GIT_SSL_CAINFO: certFile,
      NODE_USE_ENV_PROXY: "1",
      HTTPS_PROXY: proxyUrl,
      https_proxy: proxyUrl,
      // The fake Anthropic API and the server's own loopback listeners stay direct.
      NO_PROXY: "127.0.0.1,localhost,::1",
      no_proxy: "127.0.0.1,localhost,::1",
    },
    setupProject,
    advanceRemote,
    /** Records whether the project's origin/main moved past setup, i.e. the server fetched a push. */
    checkFetched: (project: string) =>
      run("git", ["rev-parse", "refs/remotes/origin/main"], { cwd: project }).pipe(
        Effect.map(({ stdout }) => {
          fetchedPush = stdout.trim() !== publishedMain;
        }),
      ),
    verify: Effect.gen(function* () {
      yield* Console.error(`fake Git remote served ${fetches} fetch requests`);
      const missing = fetches === 0 ? ["git fetch"] : [];
      if (pushes > 0 && !fetchedPush) missing.push("a fetch that brought in a pushed commit");
      if (missing.length > 0) {
        return yield* new ScenarioError({
          message: `the soak never reached the fake Git remote for ${missing.join(", ")}`,
        });
      }
    }),
  };
});

export type FakeGitHub = Effect.Success<ReturnType<typeof serveFakeGitHub>>;
