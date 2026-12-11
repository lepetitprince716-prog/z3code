import { assert, it } from "@effect/vitest";
import {
  McpServerName,
  ProviderInstanceId,
  ProviderSessionId,
  ProviderThreadId,
  ThreadId,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as ProviderSessionManager from "../orchestration-v2/ProviderSessionManager.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as McpSignIn from "./McpSignIn.ts";

const threadId = ThreadId.make("thread-a");
const providerThreadId = ProviderThreadId.make("provider-thread-a");
const providerSessionId = ProviderSessionId.make("provider-session-a");
const claude = ProviderInstanceId.make("claudeAgent");
const input = { threadId, providerThreadId, server: McpServerName.make("logs") };

const harness = () => {
  const calls = { native: [] as Array<string> };
  const layer = McpSignIn.layer.pipe(
    Layer.provide(
      Layer.mock(ThreadManagementService.ThreadManagementService)({
        getThreadRecords: () =>
          Effect.succeed({
            providerThreads: [
              { id: providerThreadId, providerSessionId, providerInstanceId: claude },
            ],
          } as never),
      }),
    ),
    Layer.provide(
      Layer.mock(ProviderSessionManager.ProviderSessionManagerV2)({
        get: () =>
          Effect.succeedSome({
            mcpSignIn: {
              start: () =>
                Effect.sync(() => {
                  calls.native.push("start");
                  return { authorizationUrl: "https://agent.example/authorize" };
                }),
              complete: () => Effect.sync(() => void calls.native.push("complete")),
            },
          } as never),
      }),
    ),
  );
  return { calls, signIn: McpSignIn.McpSignIn.pipe(Effect.provide(layer)) };
};

const callbackUrl = "http://127.0.0.1:4000/callback?code=c";

it.effect("signs in through the agent that reported the server", () =>
  Effect.gen(function* () {
    const { calls, signIn } = harness();
    const service = yield* signIn;
    const started = yield* service.start(input);
    assert.strictEqual(started.authorizationUrl, "https://agent.example/authorize");
    yield* service.complete({ ...input, callbackUrl });
    assert.deepStrictEqual(calls.native, ["start", "complete"]);
  }),
);
