import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import type { ObservabilitySettings } from "@t3tools/contracts";
import { DEFAULT_SIGNAL_EXPORT } from "@t3tools/shared/observability";
import * as OtelEnvironment from "@t3tools/shared/otelEnvironment";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Tracer from "effect/Tracer";
import * as NetAddress from "effect/net/NetAddress";
import {
  HttpClient,
  HttpClientError,
  HttpClientResponse,
  HttpServer,
  HttpServerRequest,
  HttpServerResponse,
} from "effect/http";
import { describe } from "vite-plus/test";

import * as ServerConfig from "../config.ts";
import * as ServerHttpClient from "../serverHttpClient.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as OtlpEndpointCheck from "./OtlpEndpointCheck.ts";

interface PostedRequest {
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
  readonly signal: AbortSignal;
}

const checkWith = (
  status: number | null,
  overrides: Partial<ServerConfig.ServerConfig["Service"]> = {},
  httpClientLayer?: Layer.Layer<HttpClient.HttpClient>,
  saved: Partial<ObservabilitySettings> = {},
) => {
  const requests: Array<PostedRequest> = [];
  const httpClient = HttpClient.make((request, _url, signal) => {
    requests.push({
      url: request.url,
      headers: request.headers,
      body: request.body._tag === "Uint8Array" ? new TextDecoder().decode(request.body.body) : "",
      signal,
    });
    return status === null
      ? Effect.fail(
          new HttpClientError.HttpClientError({
            reason: new HttpClientError.TransportError({ request }),
          }),
        )
      : Effect.succeed(HttpClientResponse.fromWeb(request, new Response(null, { status })));
  });
  const configLayer = Layer.effect(
    ServerConfig.ServerConfig,
    Effect.gen(function* () {
      const config = yield* ServerConfig.ServerConfig;
      return ServerConfig.make({ ...config, ...overrides });
    }),
  ).pipe(Layer.provide(ServerConfig.layerTest(process.cwd(), { prefix: "t3-otlp-check-" })));
  const layer = OtlpEndpointCheck.layer.pipe(
    Layer.provide(httpClientLayer ?? Layer.succeed(HttpClient.HttpClient, httpClient)),
    Layer.provide(configLayer),
    Layer.provide(ServerSettings.layerTest({ observability: saved })),
    Layer.provide(NodeServices.layer),
  );
  return { requests, layer };
};

const check = (input: Parameters<OtlpEndpointCheck.OtlpEndpointCheck["Service"]["check"]>[0]) =>
  Effect.gen(function* () {
    const service = yield* OtlpEndpointCheck.OtlpEndpointCheck;
    return yield* service.check(input);
  });

const loopbackOrigin = Effect.gen(function* () {
  const server = yield* HttpServer.HttpServer;
  if (!NetAddress.isInetAddress(server.address)) {
    return yield* Effect.die(new Error("Expected a TCP address"));
  }
  return `http://127.0.0.1:${server.address.port}`;
});

describe("OtlpEndpointCheck", () => {
  it.effect("sends each signal's check to its saved endpoint and nowhere else", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const received: Array<string> = [];
        const server = yield* HttpServer.HttpServer;
        yield* server.serve(
          Effect.gen(function* () {
            const request = yield* HttpServerRequest.HttpServerRequest;
            yield* request.text;
            received.push(request.url);
            return HttpServerResponse.empty({ status: 200 });
          }),
        );
        const origin = yield* loopbackOrigin;
        const { layer } = checkWith(
          200,
          {
            otlpTracesUrl: `${origin}/running/traces`,
            otlpMetricsUrl: `${origin}/running/metrics`,
            otlpLogsUrl: `${origin}/running/logs`,
          },
          ServerHttpClient.layer,
          { otlpTracesUrl: `${origin}/saved/traces`, otlpMetricsUrl: `${origin}/running/metrics` },
        );
        const results = yield* Effect.forEach(["traces", "metrics", "logs"] as const, (signal) =>
          check({ signal }),
        ).pipe(Effect.provide(layer));

        assert.deepStrictEqual(
          results.map((result) => result._tag),
          ["Accepted", "Accepted", "Unreachable"],
        );
        assert.deepStrictEqual(received, ["/saved/traces", "/running/metrics"]);
      }),
    ).pipe(Effect.provide(NodeHttpServer.layerTest)),
  );

  it.effect("sends the running headers only when the saved endpoint is the running one", () => {
    const signalExport = { ...DEFAULT_SIGNAL_EXPORT, headers: { "x-api-key": "secret" } };
    const { requests, layer } = checkWith(
      200,
      {
        otlpTracesUrl: "https://collector.example.com/v1/traces",
        otlpMetricsUrl: "https://collector.example.com/v1/metrics",
        otlpTracesExport: signalExport,
        otlpMetricsExport: signalExport,
        otelEnvironment: OtelEnvironment.none,
      },
      undefined,
      {
        otlpTracesUrl: "https://collector.example.com/v1/traces",
        otlpMetricsUrl: "https://elsewhere.example.com/v1/metrics",
      },
    );
    return Effect.gen(function* () {
      yield* check({ signal: "traces" });
      yield* check({ signal: "metrics" });

      assert.deepStrictEqual(
        requests.map((request) => [request.url, request.headers["x-api-key"]]),
        [
          ["https://collector.example.com/v1/traces", "secret"],
          ["https://elsewhere.example.com/v1/metrics", undefined],
        ],
      );
    }).pipe(Effect.provide(layer));
  });

  it.effect("keeps endpoint URLs and credentials out of traces", () => {
    const url = "https://collector.example.com/v1/logs?api_key=$TEST_KEY";
    const requests: Array<{ url: string; headers: Headers }> = [];
    const send: typeof fetch = async (input, init) => {
      requests.push({ url: String(input), headers: new Headers(init?.headers) });
      return new Response(null, { status: 200 });
    };
    const { layer } = checkWith(
      200,
      {
        otlpLogsUrl: url,
        otlpLogsExport: {
          ...DEFAULT_SIGNAL_EXPORT,
          headers: { "x-honeycomb-team": "header-secret" },
        },
        otelEnvironment: OtelEnvironment.none,
      },
      ServerHttpClient.layer,
      { otlpLogsUrl: url },
    );
    const recorded: Array<unknown> = [];
    const tracer = Tracer.make({
      span: (options) => {
        const span = new Tracer.NativeSpan(options);
        const end = span.end.bind(span);
        span.end = (endTime, exit) => {
          end(endTime, exit);
          recorded.push({ name: span.name, attributes: Object.fromEntries(span.attributes) });
        };
        return span;
      },
    });
    return Effect.gen(function* () {
      yield* check({ signal: "logs" }).pipe(Effect.withTracer(tracer));

      assert.strictEqual(
        requests[0]?.url,
        "https://collector.example.com/v1/logs?api_key=query-secret",
      );
      assert.strictEqual(requests[0]?.headers.get("x-honeycomb-team"), "header-secret");
      assert.notInclude(JSON.stringify(recorded), "secret");
    }).pipe(
      Effect.provide(layer),
      Effect.provideService(FetchHttpClient.Fetch, send),
      Effect.provideService(HostProcess.Environment, { TEST_KEY: "query-secret" }),
    );
  });

  it.effect("does not forward credentials through a receiver redirect", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const requests: Array<{ url: string; apiKey: string | undefined }> = [];
        const server = yield* HttpServer.HttpServer;
        yield* server.serve(
          Effect.gen(function* () {
            const request = yield* HttpServerRequest.HttpServerRequest;
            yield* request.text;
            requests.push({ url: request.url, apiKey: request.headers["x-api-key"] });
            return request.url === "/v1/traces"
              ? HttpServerResponse.redirect("/other", { status: 307 })
              : HttpServerResponse.empty({ status: 200 });
          }),
        );
        const url = `${yield* loopbackOrigin}/v1/traces`;
        const { layer } = checkWith(
          200,
          {
            otlpTracesUrl: url,
            otlpTracesExport: { ...DEFAULT_SIGNAL_EXPORT, headers: { "x-api-key": "secret" } },
          },
          ServerHttpClient.layer,
          { otlpTracesUrl: url },
        );
        const result = yield* check({ signal: "traces" }).pipe(Effect.provide(layer));

        assert.deepStrictEqual(result, { _tag: "Rejected", status: 307 });
        assert.deepStrictEqual(requests, [{ url: "/v1/traces", apiKey: "secret" }]);
      }),
    ).pipe(Effect.provide(NodeHttpServer.layerTest)),
  );
});
