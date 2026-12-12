// @effect-diagnostics nodeBuiltinImport:off -- a raw loopback listener records exactly what arrives.
import * as NodeHttp from "node:http";
import type * as NodeNet from "node:net";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { FetchHttpClient, HttpClient, HttpClientError } from "effect/http";

import * as ServerHttpClient from "./serverHttpClient.ts";

/** A loopback listener: `/redirect` answers 302 to `/target`; every request is recorded. */
const listen = Effect.acquireRelease(
  Effect.promise(async () => {
    const seen: Array<{ readonly url: string; readonly headers: NodeHttp.IncomingHttpHeaders }> =
      [];
    const server = NodeHttp.createServer((request, response) => {
      seen.push({ url: request.url ?? "", headers: request.headers });
      if (request.url === "/redirect") {
        response.writeHead(302, { location: "/target" }).end();
      } else {
        response.end("ok");
      }
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as NodeNet.AddressInfo;
    return { server, seen, origin: `http://127.0.0.1:${port}` };
  }),
  ({ server }) => Effect.promise(() => new Promise((resolve) => server.close(resolve))),
);

const get = (url: string) =>
  HttpClient.get(url).pipe(
    Effect.flatMap((response) => response.text.pipe(Effect.as(response.status))),
    Effect.provide(ServerHttpClient.layer),
  );

it.effect("sends no b3 or traceparent header", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const { seen, origin } = yield* listen;
      yield* get(`${origin}/target`).pipe(Effect.withSpan("caller"));
      assert.deepStrictEqual(
        seen.map((request) => request.url),
        ["/target"],
      );
      assert.isUndefined(seen[0]?.headers.b3);
      assert.isUndefined(seen[0]?.headers.traceparent);
    }),
  ),
);

it.effect("fails on a redirect instead of following it", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const { seen, origin } = yield* listen;
      const error = yield* get(`${origin}/redirect`).pipe(Effect.flip);
      assert.isTrue(HttpClientError.isHttpClientError(error));
      assert.strictEqual(error.reason._tag, "TransportError");
      assert.deepStrictEqual(
        seen.map((request) => request.url),
        ["/redirect"],
      );
    }),
  ),
);

it.effect("returns the redirect itself when the caller asks for manual redirects", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const { seen, origin } = yield* listen;
      const status = yield* get(`${origin}/redirect`).pipe(
        Effect.provideService(FetchHttpClient.RequestInit, { redirect: "manual" }),
      );
      assert.strictEqual(status, 302);
      assert.deepStrictEqual(
        seen.map((request) => request.url),
        ["/redirect"],
      );
    }),
  ),
);
