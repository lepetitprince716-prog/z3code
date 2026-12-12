import * as Schema from "effect/Schema";

import { PositiveInt, ThreadId, TurnItemId } from "./baseSchemas.ts";

/** Off; a block translates when the user asks; or a block that streams on screen also translates as it settles. */
export const ThinkingTranslationMode = Schema.Literals(["off", "onRequest", "followStreaming"]);
export type ThinkingTranslationMode = typeof ThinkingTranslationMode.Type;

/** The interface languages; a client asks for the one on its screen. */
export const ThinkingTranslationLanguage = Schema.Literals(["en", "zh"]);
export type ThinkingTranslationLanguage = typeof ThinkingTranslationLanguage.Type;

export const TranslateReasoningInput = Schema.Struct({
  threadId: ThreadId,
  itemId: TurnItemId,
  language: ThinkingTranslationLanguage,
  /** How many leading settled paragraphs to translate; the server never goes past its own settled text. */
  paragraphs: PositiveInt,
});
export type TranslateReasoningInput = typeof TranslateReasoningInput.Type;

export const TranslateReasoningResult = Schema.Struct({
  paragraphs: Schema.Array(Schema.String),
});
export type TranslateReasoningResult = typeof TranslateReasoningResult.Type;

export class TranslateReasoningError extends Schema.TaggedError<TranslateReasoningError>()(
  "TranslateReasoningError",
  { detail: Schema.String },
) {
  override get message(): string {
    return this.detail;
  }
}

const FENCE = /^\s*(?:```|~~~)/;

/**
 * The paragraphs of a thinking block that will not change: all of them once it settles, and while
 * it streams, those already followed by a blank line. A fenced block stays in one paragraph.
 */
export function settledThinkingParagraphs(text: string, streaming: boolean): string[] {
  const paragraphs: string[] = [];
  let lines: string[] = [];
  let fenced = false;
  for (const line of text.split("\n")) {
    if (FENCE.test(line)) fenced = !fenced;
    if (fenced || line.trim() !== "") {
      lines.push(line);
      continue;
    }
    if (lines.length > 0) paragraphs.push(lines.join("\n"));
    lines = [];
  }
  if (!streaming && lines.length > 0) paragraphs.push(lines.join("\n"));
  return paragraphs;
}
