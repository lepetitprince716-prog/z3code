import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as TestClock from "effect/testing/TestClock";
import { describe } from "vite-plus/test";

import * as OpenCodeRuntime from "../OpenCodeRuntime.ts";
import * as OpenCodeServerLedger from "../OpenCodeServerLedger.ts";
import * as OpenCode2Client from "./OpenCode2Client.ts";
import * as OpenCode2Server from "./OpenCode2Server.ts";

// Shapes and content types observed on `opencode serve` 2.0.18 (pid and port replaced). 1.x
// answers /api/info with its web UI: 200 text/html.
const UNAUTHORIZED_BODY = '{"_tag":"UnauthorizedError","message":"Authentication required"}';
const FAKE_SERVER = `import { createServer } from "node:http";
const expected = "Basic " + Buffer.from("opencode:" + process.env.OPENCODE_PASSWORD).toString("base64");
const server = createServer((request, response) => {
  if (request.headers.authorization !== expected) {
    response.writeHead(401, { "content-type": "application/json", "www-authenticate": "Basic" });
    response.end(${JSON.stringify(UNAUTHORIZED_BODY)});
    return;
  }
  response.writeHead(200, { "content-type": "application/json" });
  response.end(JSON.stringify({ version: "2.0.18", pid: process.pid, urls: [], paths: { tmp: "/tmp" } }));
});
server.listen(0, "127.0.0.1", () => {
  process.stdout.write("server listening on http://127.0.0.1:" + server.address().port + "\\n");
  process.stdout.write("server password not-the-t3-password\\n");
});
`;

describe("OpenCode2Server spawned server", () => {
  it.effect("reports local server failures without exposing the address or port", () =>
    Effect.gen(function* () {
      const url = "http://127.0.0.1:4096";
      const detail = (body: string, status: number, contentType: string) =>
        Effect.gen(function* () {
          const http = HttpClient.make((request) =>
            status === 0
              ? Effect.never
              : Effect.succeed(
                  HttpClientResponse.fromWeb(
                    request,
                    new Response(body, {
                      status,
                      headers: { "content-type": contentType },
                    }),
                  ),
                ),
          );
          const api = yield* OpenCode2Client.make.pipe(
            Effect.provideService(HttpClient.HttpClient, http),
          );
          const runtime = Layer.mock(OpenCodeRuntime.OpenCodeRuntime)({
            createOpenCodeSdkClient: () => {
              throw new Error("Unexpected OpenCode 1 SDK client");
            },
            startOpenCodeServerProcess: ({ verify }) =>
              verify!(url).pipe(
                Effect.flatMap(() => Effect.die("Unexpected verification success")),
              ),
          });
          const server = yield* OpenCode2Server.make({
            binaryPath: "opencode",
            directory: "/project",
            environment: {},
          }).pipe(
            Effect.provide(runtime),
            Effect.provideService(OpenCode2Client.OpenCode2Client, api),
          );
          return (yield* server.withConnection(() => Effect.void).pipe(Effect.flip)).detail;
        });
      const pending = yield* detail("", 0, "").pipe(Effect.forkChild({ startImmediately: true }));
      yield* TestClock.adjust("10 seconds");
      const details = [
        yield* detail("", 401, "text/plain"),
        yield* detail("http://127.0.0.1:4096", 502, "text/plain"),
        yield* detail("<!doctype html>", 200, "text/html"),
        yield* Fiber.join(pending),
      ];
      assert.deepStrictEqual(details, [
        "The OpenCode server rejected the server password.",
        "The OpenCode server returned HTTP 502.",
        "The server is not an OpenCode 2 server.",
        "Timed out waiting for the OpenCode server.",
      ]);
      for (const message of details) {
        assert.notInclude(message, "127.0.0.1");
        assert.notInclude(message, "4096");
      }
    }).pipe(Effect.provide(NodeCrypto.layer)),
  );

  it.live("is ready once /api/info accepts the generated password", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const platform = yield* HostProcess.Platform;
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "t3-opencode2-fake-" });
      const isWindows = platform === "win32";
      const binaryPath = path.join(directory, isWindows ? "opencode.cmd" : "opencode");
      const scriptPath = path.join(directory, "opencode.mjs");
      yield* fs.writeFileString(scriptPath, FAKE_SERVER);
      yield* fs.writeFileString(
        binaryPath,
        isWindows
          ? `@echo off\r\n"${yield* HostProcess.ExecutablePath}" "${scriptPath}" %*\r\n`
          : `#!/bin/sh\nexec "${yield* HostProcess.ExecutablePath}" "${scriptPath}" "$@"\n`,
      );
      if (!isWindows) yield* fs.chmod(binaryPath, 0o755);

      const server = yield* OpenCode2Server.make({
        binaryPath,
        directory,
        environment: { ...(yield* HostProcess.Environment), OPENCODE_SERVER_PASSWORD: "ambient" },
      });
      const first = yield* server.withConnection((connection) => Effect.succeed(connection));
      const second = yield* server.withConnection((connection) => Effect.succeed(connection));
      assert.strictEqual(first.version, "2.0.18");
      assert.strictEqual(second.client, first.client);
      return first.processExit;
    }).pipe(
      Effect.scoped,
      Effect.flatten,
      Effect.provide(
        Layer.mergeAll(
          OpenCode2Client.layer,
          OpenCodeRuntime.layer.pipe(Layer.provide(OpenCodeServerLedger.layerTest)),
        ).pipe(
          Layer.provideMerge(
            Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, FetchHttpClient.layer),
          ),
        ),
      ),
    ),
  );
});
