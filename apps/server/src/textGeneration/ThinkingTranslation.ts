import {
  type ModelSelection,
  type OrchestrationV2TurnItem,
  type ThinkingTranslationLanguage,
  TranslateReasoningError,
  type TranslateReasoningResult,
  settledThinkingParagraphs,
  thinkingTranslationGenerator,
} from "@t3tools/contracts";
import * as Cache from "effect/Cache";
import * as Context from "effect/Context";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as Exit from "effect/Exit";
import * as Hash from "effect/Hash";
import * as Layer from "effect/Layer";

import * as ServerSettings from "../serverSettings.ts";
import * as TextGenerators from "./TextGenerators.ts";

interface TranslationRequest {
  /** The item as the thread projection serves it; null when the thread has no such item. */
  readonly item: OrchestrationV2TurnItem | null;
  readonly paragraphs: number;
  readonly language: ThinkingTranslationLanguage;
}

/** Translates the visible text of thinking blocks through the configured text endpoint. */
export class ThinkingTranslation extends Context.Service<
  ThinkingTranslation,
  {
    /** Translates the leading settled paragraphs of a thinking block; refuses any other item. */
    readonly translate: (
      input: TranslationRequest,
    ) => Effect.Effect<TranslateReasoningResult, TranslateReasoningError>;
  }
>()("t3/textGeneration/ThinkingTranslation") {}

const LANGUAGE_NAMES: Record<ThinkingTranslationLanguage, string> = {
  en: "English",
  zh: "Simplified Chinese",
};

// Part of every cache key: a changed prompt must not serve translations made with the old one.
const PROMPT_VERSION = "1";
const CACHE_CAPACITY = 1024;
// One local model server usually runs one request at a time; a second keeps it busy without a queue.
const CONCURRENCY = 2;

const translationPrompt = (language: ThinkingTranslationLanguage, paragraph: string) =>
  [
    `Translate the text between the markers into ${LANGUAGE_NAMES[language]}.`,
    "Keep Markdown, code, commands, file paths, identifiers and URLs as they are.",
    "Reply with the translation only, without the markers.",
    "",
    "<<<",
    paragraph,
    ">>>",
  ].join("\n");

/** Equal by content hash; carries what a miss needs to ask the endpoint. */
class TranslationKey implements Equal.Equal {
  readonly digest: string;
  readonly selection: ModelSelection;
  readonly prompt: string;
  constructor(digest: string, selection: ModelSelection, prompt: string) {
    this.digest = digest;
    this.selection = selection;
    this.prompt = prompt;
  }
  [Equal.symbol](that: unknown) {
    return that instanceof TranslationKey && that.digest === this.digest;
  }
  [Hash.symbol]() {
    return Hash.string(this.digest);
  }
}

/** @public */
export const make = Effect.gen(function* () {
  const settingsService = yield* ServerSettings.ServerSettingsService;
  const textGenerators = yield* TextGenerators.TextGenerators;
  const digester = yield* Digest.Digest;
  // Successes stay until evicted; a failure is dropped at once so the next request retries.
  // Concurrent requests for one paragraph share a single endpoint call.
  const translations = yield* Cache.makeWith(
    (key: TranslationKey) => textGenerators.generateText(key.selection, key.prompt),
    {
      capacity: CACHE_CAPACITY,
      timeToLive: (exit) => (Exit.isSuccess(exit) ? Infinity : 0),
    },
  );

  const translate = Effect.fn("ThinkingTranslation.translate")(
    function* (input: TranslationRequest) {
      const { item } = input;
      if (item?.type !== "reasoning") {
        return yield* new TranslateReasoningError({ detail: "This is not a thinking block." });
      }
      const settings = yield* settingsService.getSettings.pipe(
        Effect.mapError(
          () =>
            new TranslateReasoningError({ detail: "Couldn't read this environment's settings." }),
        ),
      );
      if (settings.thinkingTranslation === "off") {
        return yield* new TranslateReasoningError({
          detail: "Thinking translation is off. Turn it on in Settings → Threads.",
        });
      }
      const generator = thinkingTranslationGenerator(settings);
      if (generator === undefined) {
        return yield* new TranslateReasoningError({
          detail:
            "Thinking translation needs a text endpoint. Choose one as the text generation model in Settings → Threads.",
        });
      }
      const selection = settings.textGenerationModelSelection;
      const paragraphs = settledThinkingParagraphs(item.text, item.streaming).slice(
        0,
        input.paragraphs,
      );
      const translated = yield* Effect.forEach(
        paragraphs,
        (paragraph) =>
          digester
            .digestHex(
              Digest.sha256,
              new TextEncoder().encode(
                JSON.stringify([
                  PROMPT_VERSION,
                  selection.instanceId,
                  generator.baseUrl,
                  selection.model,
                  input.language,
                  paragraph,
                ]),
              ),
            )
            .pipe(
              Effect.flatMap((digest) =>
                Cache.get(
                  translations,
                  new TranslationKey(
                    digest,
                    selection,
                    translationPrompt(input.language, paragraph),
                  ),
                ),
              ),
            ),
        { concurrency: CONCURRENCY },
      );
      return { paragraphs: translated };
    },
    Effect.mapError((error) =>
      error._tag === "TranslateReasoningError"
        ? error
        : new TranslateReasoningError({ detail: error.detail }),
    ),
  );

  return ThinkingTranslation.of({ translate });
});

export const layer = Layer.effect(ThinkingTranslation, make);
