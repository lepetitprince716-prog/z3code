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
