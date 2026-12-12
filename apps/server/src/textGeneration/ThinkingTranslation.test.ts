import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { it } from "@effect/vitest";
import {
  MessageId,
  type OrchestrationV2TurnItem,
  ProviderInstanceId,
  type ServerSettings,
  type ThinkingTranslationLanguage,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import { expect, vi } from "vite-plus/test";

import * as ServerHttpClient from "../serverHttpClient.ts";
import * as ServerSettingsModule from "../serverSettings.ts";
import * as TextGenerators from "./TextGenerators.ts";
import * as ThinkingTranslation from "./ThinkingTranslation.ts";

const LOCAL = ProviderInstanceId.make("local-llm");

type Overrides = Parameters<typeof ServerSettingsModule.layerTest>[0];

const settingsFor = (overrides: Overrides = {}): Overrides => ({
  thinkingTranslation: "onRequest",
  textGenerationModelSelection: { instanceId: LOCAL, model: "small-model" },
  textGenerators: {
    [LOCAL]: { kind: "openaiCompatible", baseUrl: "http://127.0.0.1:8080/v1" },
  },
  ...overrides,
});

const layer = (overrides?: Overrides) =>
  ThinkingTranslation.layer.pipe(
    Layer.provideMerge(Layer.effect(TextGenerators.TextGenerators, TextGenerators.make)),
    Layer.provideMerge(ServerSettingsModule.layerTest(settingsFor(overrides))),
    Layer.provide(ServerHttpClient.layer),
    Layer.provide(NodeCrypto.layerDigest),
  );

/** A local OpenAI-compatible endpoint that tags each paragraph it translates. */
const localEndpoint = () => {
  const received: Array<{ model: string; text: string }> = [];
  const fetch = vi.fn<typeof globalThis.fetch>(async (url, init) => {
    expect(String(url)).toBe("http://127.0.0.1:8080/v1/chat/completions");
    const body = JSON.parse(String(init?.body));
    const prompt: string = body.messages[0].content;
    const text = prompt.slice(prompt.indexOf("<<<\n") + 4, prompt.lastIndexOf("\n>>>"));
    received.push({ model: body.model, text });
    const language = prompt.includes("Simplified Chinese") ? "zh" : "en";
    return Response.json({ choices: [{ message: { content: `[${language}] ${text}` } }] });
  });
  return { fetch, received };
};

const run = <A, E>(
  effect: Effect.Effect<
    A,
    E,
    ThinkingTranslation.ThinkingTranslation | ServerSettingsModule.ServerSettingsService
  >,
  endpoint: ReturnType<typeof localEndpoint>,
  overrides?: Overrides,
) =>
  effect.pipe(
    Effect.provide(layer(overrides)),
    Effect.provideService(FetchHttpClient.Fetch, endpoint.fetch),
  );

const itemBase = {
  id: TurnItemId.make("turn-item:reasoning"),
  threadId: ThreadId.make("thread"),
  runId: null,
  nodeId: null,
  providerThreadId: null,
  providerTurnId: null,
  nativeItemRef: null,
  parentItemId: null,
  ordinal: 1,
  status: "completed",
  title: null,
  startedAt: null,
  completedAt: null,
  updatedAt: DateTime.makeUnsafe(0),
} as const;

const translate = ({
  text = "First thought.\n\nSecond thought.",
  streaming = false,
  item = { ...itemBase, type: "reasoning", text, streaming },
  paragraphs = 10,
  language = "zh",
}: {
  readonly text?: string;
  readonly streaming?: boolean;
  readonly item?: OrchestrationV2TurnItem | null;
  readonly paragraphs?: number;
  readonly language?: ThinkingTranslationLanguage;
}) =>
  ThinkingTranslation.ThinkingTranslation.use((service) =>
    service.translate({ item, paragraphs, language }),
  );

it.effect("serves a repeated translation from the cache without calling the endpoint", () => {
  const endpoint = localEndpoint();
  return Effect.gen(function* () {
    const first = yield* translate({ paragraphs: 1 });
    expect(first.paragraphs).toEqual(["[zh] First thought."]);
    expect(endpoint.received).toEqual([{ model: "small-model", text: "First thought." }]);

    // A wider request only sends the paragraph it has not seen.
    const both = yield* translate({});
    expect(both.paragraphs).toEqual(["[zh] First thought.", "[zh] Second thought."]);
    expect(endpoint.fetch).toHaveBeenCalledTimes(2);

    // The second time, everything comes from the cache.
    expect(yield* translate({})).toEqual(both);
    expect(endpoint.fetch).toHaveBeenCalledTimes(2);

    // Another language is another translation.
    const english = yield* translate({ language: "en", paragraphs: 1 });
    expect(english.paragraphs).toEqual(["[en] First thought."]);
    expect(endpoint.fetch).toHaveBeenCalledTimes(3);
  }).pipe((effect) => run(effect, endpoint));
});

it.effect("asks the endpoint once when two requests want the same paragraph", () => {
  const endpoint = localEndpoint();
  return Effect.gen(function* () {
    const [left, right] = yield* Effect.all([translate({}), translate({})], {
      concurrency: "unbounded",
    });
    expect(left).toEqual(right);
    expect(endpoint.fetch).toHaveBeenCalledTimes(2);
  }).pipe((effect) => run(effect, endpoint));
});

it.effect("never sends the paragraph a streaming block is still writing", () => {
  const endpoint = localEndpoint();
  return Effect.gen(function* () {
    const result = yield* translate({
      text: "Settled paragraph.\n\nStill being writ",
      streaming: true,
    });
    expect(result.paragraphs).toEqual(["[zh] Settled paragraph."]);
    expect(endpoint.received.map(({ text }) => text)).toEqual(["Settled paragraph."]);
  }).pipe((effect) => run(effect, endpoint));
});

it.effect("translates again after the model changes", () => {
  const endpoint = localEndpoint();
  const translateWith = (model: string) =>
    Effect.gen(function* () {
      const settings = yield* ServerSettingsModule.ServerSettingsService;
      yield* settings.updateSettings({
        textGenerationModelSelection: { instanceId: LOCAL, model },
      });
      return yield* translate({ paragraphs: 1 });
    });
  return Effect.gen(function* () {
    yield* translateWith("small-model");
    yield* translateWith("small-model");
    yield* translateWith("larger-model");
    expect(endpoint.received.map(({ model }) => model)).toEqual(["small-model", "larger-model"]);
  }).pipe((effect) => run(effect, endpoint));
});

it.effect("does not keep a failed translation", () => {
  const endpoint = localEndpoint();
  endpoint.fetch.mockResolvedValueOnce(
    Response.json({ error: { message: "model is loading" } }, { status: 503 }),
  );
  return Effect.gen(function* () {
    const failure = yield* Effect.flip(translate({ paragraphs: 1 }));
    expect(failure.detail).toBe("127.0.0.1:8080 returned HTTP 503: model is loading");
    expect((yield* translate({ paragraphs: 1 })).paragraphs).toEqual(["[zh] First thought."]);
    expect(endpoint.fetch).toHaveBeenCalledTimes(2);
  }).pipe((effect) => run(effect, endpoint));
});

it.effect("refuses anything but a thinking block without contacting the endpoint", () => {
  const endpoint = localEndpoint();
  return Effect.gen(function* () {
    const message: OrchestrationV2TurnItem = {
      ...itemBase,
      type: "assistant_message",
      messageId: MessageId.make("message"),
      text: "The answer.",
      streaming: false,
    };
    for (const item of [message, null]) {
      const failure = yield* Effect.flip(translate({ item }));
      expect(failure.detail).toBe("This is not a thinking block.");
    }
    expect(endpoint.fetch).not.toHaveBeenCalled();
  }).pipe((effect) => run(effect, endpoint));
});

const refusals: ReadonlyArray<[string, Overrides, string]> = [
  [
    "translation is off",
    { thinkingTranslation: "off" },
    "Thinking translation is off. Turn it on in Settings → Threads.",
  ],
  [
    "the text generation model is an agent CLI",
    {
      textGenerationModelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt" },
    } satisfies Partial<ServerSettings>,
    "Thinking translation needs a text endpoint. Choose one as the text generation model in Settings → Threads.",
  ],
  [
    "the text endpoint is turned off",
    {
      textGenerators: {
        [LOCAL]: { kind: "openaiCompatible", baseUrl: "http://127.0.0.1:8080/v1", enabled: false },
      },
    },
    "Thinking translation needs a text endpoint. Choose one as the text generation model in Settings → Threads.",
  ],
];

it.effect.each(refusals)("contacts nothing when %s", ([, overrides, detail]) => {
  const endpoint = localEndpoint();
  return Effect.gen(function* () {
    const failure = yield* Effect.flip(translate({}));
    expect(failure.detail).toBe(detail);
    expect(endpoint.fetch).not.toHaveBeenCalled();
  }).pipe((effect) => run(effect, endpoint, overrides));
});
