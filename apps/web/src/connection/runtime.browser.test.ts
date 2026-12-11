import { assert, describe, expect, it } from "@effect/vitest";
import {
  connectionRouteId,
  connectionRoutes,
  CredentialStore,
  EnvironmentRegistry,
} from "@t3tools/client-runtime/connection";
import { provideAtomRuntime } from "@t3tools/client-runtime/state/runtime";
import { ORCHESTRATION_PROTOCOL_VERSION } from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as SubscriptionRef from "effect/SubscriptionRef";
import { AsyncResult, AtomRegistry } from "effect/reactivity";
import { vi } from "vite-plus/test";

import { connectPairing } from "./onboarding";
import { connectionAtomRuntime } from "./runtime";

function visit(path: string): Disposable {
  const previous = `${window.location.pathname}${window.location.search}`;
  window.history.replaceState(window.history.state, "", path);
  return {
    [Symbol.dispose]: () => window.history.replaceState(window.history.state, "", previous),
  };
}

describe("connectionAtomRuntime", () => {
  it.effect("pairs directly with a key-bound session when the server supports renewal", () =>
    Effect.gen(function* () {
      const host = "https://workstation.example.test";
      let pairingProof: string | null = null;
      using _fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
        switch (String(input)) {
          case `${host}/.well-known/t3/environment`:
            return Response.json({
              environmentId: "direct-pairing-test",
              label: "Workstation",
              platform: { os: "linux", arch: "x64" },
              serverVersion: "0.0.0-test",
              orchestrationProtocolVersion: ORCHESTRATION_PROTOCOL_VERSION,
              capabilities: { repositoryIdentity: true, accessTokenRenewal: true },
            });
          case `${host}/oauth/token`:
            pairingProof = new Headers(init?.headers).get("dpop");
            return Response.json({
              access_token: "paired-access-token",
              issued_token_type: "urn:ietf:params:oauth:token-type:access_token",
              token_type: pairingProof === null ? "Bearer" : "DPoP",
              expires_in: 3600,
              scope: "orchestration:read",
            });
          default:
            return new Response(null, { status: 404 });
        }
      });
      const registry = AtomRegistry.make();
      using _mounted = { [Symbol.dispose]: registry.mount(connectionAtomRuntime) };
      const environmentId = yield* connectPairing.run(registry, {
        host,
        pairingCode: "pairing-code",
      });
      const credential = yield* Effect.gen(function* () {
        const environments = yield* EnvironmentRegistry.EnvironmentRegistry;
        const store = yield* CredentialStore.ConnectionCredentialStore;
        const entry = (yield* SubscriptionRef.get(environments.entries)).get(environmentId);
        assert(entry !== undefined);
        const [route] = connectionRoutes(entry);
        assert(route !== undefined);
        const credential = yield* store.get(connectionRouteId(route.target));
        yield* environments.remove(environmentId);
        return Option.getOrThrow(credential);
      }).pipe(provideAtomRuntime(registry, connectionAtomRuntime));
      expect(credential).toMatchObject({
        _tag: "DpopConnectionCredential",
        accessToken: "paired-access-token",
      });
      expect(pairingProof).toMatch(/^[\w-]+\.[\w-]+\.[\w-]+$/);
    }),
  );

  it("connects to no environment on the guest page", async () => {
    using _page = visit("/guest?share=share-1");
    using socket = vi.spyOn(window, "WebSocket");
    const registry = AtomRegistry.make();
    using _mounted = { [Symbol.dispose]: registry.mount(connectionAtomRuntime) };
    await vi.waitFor(() => {
      const result = registry.get(connectionAtomRuntime);
      expect(AsyncResult.isFailure(result) && String(Cause.squash(result.cause))).toContain(
        "The guest page has no environment connection.",
      );
    });
    expect(socket).not.toHaveBeenCalled();
  });
});
