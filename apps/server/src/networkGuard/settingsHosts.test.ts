// @effect-diagnostics nodeBuiltinImport:off globalFetch:off -- requests go through Node's own clients past the guard.
import * as NodeHttp from "node:http";
import type * as NodeNet from "node:net";
import { NodeHttpServer } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { ServerSettings } from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as Stream from "effect/Stream";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as PeerLinks from "../peer/PeerLinks.ts";
import * as Sqlite from "../persistence/Sqlite.ts";
import {
  descriptorOf,
  layerLinkingEnvironment,
  linkTo,
  servePeer,
} from "../peer/PeerLinks.testkit.ts";
import * as ServerSettingsService from "../serverSettings.ts";
import { NETWORK_REFUSED, readAllowedHosts, setAllowedHosts } from "./networkGuard.ts";
import { codeOf, failure, installGuardForTests } from "./networkGuard.testkit.ts";
import * as SettingsHosts from "./settingsHosts.ts";

installGuardForTests();

const settingsOf = Schema.decodeUnknownSync(ServerSettings);

it.each([
  {
    name: "a text generator's base URL",
    settings: {
      textGenerators: {
        router: { kind: "openaiCompatible", baseUrl: "https://llm.example.test/v1" },
      },
    },
    hosts: [{ host: "llm.example.test", source: "textGenerators.router.baseUrl" }],
  },
  {
    name: "the OTLP traces endpoint",
    settings: { observability: { otlpTracesUrl: "http://traces.example.test:4318/v1/traces" } },
    hosts: [{ host: "traces.example.test", source: "observability.otlpTracesUrl" }],
  },
  {
    name: "the OTLP metrics endpoint",
    settings: { observability: { otlpMetricsUrl: "http://metrics.example.test/v1/metrics" } },
    hosts: [{ host: "metrics.example.test", source: "observability.otlpMetricsUrl" }],
  },
  {
    name: "the OTLP logs endpoint",
    settings: { observability: { otlpLogsUrl: "http://logs.example.test/v1/logs" } },
    hosts: [{ host: "logs.example.test", source: "observability.otlpLogsUrl" }],
  },
  {
    name: "no MCP server, which only agent CLIs contact",
    settings: {
      mcpServers: { docs: { transport: { type: "http", url: "https://mcp.example.test/mcp" } } },
    },
    hosts: [],
  },
])("lists $name", ({ settings, hosts }) => {
  expect(SettingsHosts.settingsHosts(settingsOf(settings))).toEqual(hosts);
});

const listen = Effect.acquireRelease(
  Effect.callback<NodeHttp.Server>((resume) => {
    const server = NodeHttp.createServer((_request, response) => response.end("ok"));
    server.listen(0, "127.0.0.1", () => resume(Effect.succeed(server)));
  }),
  (server) =>
    Effect.callback<void>((resume) => {
      server.close(() => resume(Effect.void));
      server.closeAllConnections();
    }),
).pipe(Effect.map((server) => (server.address() as NodeNet.AddressInfo).port));

/** The body, or the code the request failed with. A new connection each time, which the guard judges. */
const reach = (url: string) =>
  Effect.promise(
    () =>
      new Promise<unknown>((resolve) =>
        NodeHttp.get(url, { agent: false }, (response) => {
          let body = "";
          response.on("data", (chunk) => (body += chunk));
          response.on("end", () => resolve(body));
        }).on("error", (error) => resolve(codeOf(error))),
      ),
  );

it.effect("follows the saved settings: a new address passes and the old one is refused", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const port = yield* listen;
      const tracesAt = (host: string) =>
        settingsOf({ observability: { otlpTracesUrl: `http://${host}:${port}/v1/traces` } });
      const changes = yield* Queue.unbounded<ServerSettings>();
      // Each pull announces itself, so the second pull means the first change was applied.
      const pulls = yield* Queue.unbounded<void>();
      yield* Layer.build(
        SettingsHosts.layer.pipe(
          Layer.provide(
            Layer.mock(ServerSettingsService.ServerSettingsService)({
              getSettings: Effect.succeed(tracesAt("old.test")),
              subscribeChanges: Effect.succeed(
                Stream.fromEffectRepeat(
                  Queue.offer(pulls, undefined).pipe(Effect.andThen(Queue.take(changes))),
                ),
              ),
            }),
          ),
        ),
      );
      expect(yield* reach(`http://old.test:${port}/`)).toBe("ok");

      yield* Queue.take(pulls);
      yield* Queue.offer(changes, tracesAt("new.test"));
      yield* Queue.take(pulls);
      expect(yield* reach(`http://new.test:${port}/`)).toBe("ok");
      expect(yield* reach(`http://old.test:${port}/`)).toBe(NETWORK_REFUSED);
    }),
  ),
);

it.live("lets a linked workstation's address through until the link is removed", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const box = descriptorOf("environment-box", "Box");
      const peer = yield* servePeer(box, Layer.empty);
      const database = Layer.succeedContext(yield* Layer.build(Sqlite.layerMemory));
      const start = Layer.build(
        layerLinkingEnvironment(
          descriptorOf("environment-a", "A"),
          ServerSecretStore.layer,
          database,
        ),
      );
      const context = yield* start;
      const links = Context.get(context, PeerLinks.PeerLinks);
      const linkedHosts = () =>
        readAllowedHosts().filter((entry) => entry.sources.includes("link:environment-box"));

      yield* linkTo(links, peer);
      expect(linkedHosts()).toEqual([{ host: "127.0.0.1", sources: ["link:environment-box"] }]);

      // As if it had been linked at an address that is not loopback. A restart starts with an
      // empty list, and loading the stored links fills it again.
      const host = "box.example.test";
      const address = `http://${host}:${new URL(peer.url).port}`;
      yield* Context.get(context, SqlClient.SqlClient)`
        UPDATE peer_environment_links SET urls_json = ${JSON.stringify([address])}
      `;
      setAllowedHosts("links", []);
      yield* start;
      expect(linkedHosts()).toEqual([{ host, sources: ["link:environment-box"] }]);
      expect(yield* reach(`${address}/.well-known/t3/environment`)).toContain("environment-box");

      yield* links.unlink(box.environmentId);
      expect(linkedHosts()).toEqual([]);
      expect(yield* reach(`${address}/.well-known/t3/environment`)).toBe(NETWORK_REFUSED);
    }),
  ).pipe(Effect.provide(NodeHttpServer.layerTest)),
);

it("refuses an address that no setting and no link names", async () => {
  expect(codeOf(await failure(() => fetch("http://192.0.2.10/")))).toBe(NETWORK_REFUSED);
});
