import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { FetchHttpClient, HttpClient } from "effect/http";

/**
 * The HttpClient for every request the server makes. A redirect fails the request unless the
 * caller asks for `redirect: "manual"`, and no request carries `b3` or `traceparent`.
 */
export const layer = Layer.effect(
  HttpClient.HttpClient,
  Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient;
    return HttpClient.transformResponse(
      client,
      Effect.updateContext((context: Context.Context<never>) =>
        Context.add(
          Context.add(context, FetchHttpClient.RequestInit, {
            redirect: "error",
            ...Context.getOrUndefined(context, FetchHttpClient.RequestInit),
          }),
          HttpClient.TracerPropagationEnabled,
          false,
        ),
      ),
    );
  }),
).pipe(Layer.provide(FetchHttpClient.layer));

/** Resolve collector query values below the HTTP client so traces and errors only see names. */
// Exporting spans must not create another span.
export const withOtlpCredentials = Effect.fnUntraced(function* <A, E, R>(
  request: Effect.Effect<A, E, R>,
) {
  const env = yield* HostProcess.Environment;
  const send = yield* FetchHttpClient.Fetch;
  const fetchCollector: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (!url.search) return send(input, init);
    const params = new URLSearchParams();
    for (const [name, reference] of url.searchParams) {
      const value = reference.startsWith("$") && env[reference.slice(1)];
      if (!value) throw new Error("Missing collector environment variable.");
      params.append(name, value);
    }
    url.search = params.toString();
    try {
      return await send(url, init);
    } catch {
      throw new Error("Collector request failed.");
    }
  };
  return yield* Effect.provideService(request, FetchHttpClient.Fetch, fetchCollector);
});
