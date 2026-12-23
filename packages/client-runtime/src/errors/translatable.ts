import { isMsg, mFallback, type M, type Msg } from "gt-i18n";
import * as Schema from "effect/Schema";

import { contractErrorText } from "./contractErrors.ts";
import { serverText } from "./serverSentences.ts";

/** What `msg()` returns: plain text, or an object that carries the text's values or context. */
export type Marked = string | Msg;
export const Marked = Schema.Union([Schema.String, Schema.declare(isMsg)]);

/**
 * One or more `msg()` sentences shown together. Errors carry it beside their English `message`
 * so logs and English comparisons keep working.
 */
export type MarkedText = ReadonlyArray<Marked>;
export const MarkedText = Schema.Array(Marked);
const isMarkedText = Schema.is(MarkedText);

export function markedTextEnglish(text: MarkedText): string {
  return resolveMarkedText(text);
}

export function resolveMarkedText(text: MarkedText, resolve: M = mFallback): string {
  // A full-width stop already holds the space that separates two sentences.
  return text
    .map((sentence) => resolve(sentence))
    .join(" ")
    .replace(/([。！？]) /g, "$1");
}

/** `detail` in English plus the marked text, for errors whose `message` reads `detail`. */
export function translatableDetail(...text: MarkedText): {
  readonly detail: string;
  readonly i18nMessage: MarkedText;
} {
  return { detail: markedTextEnglish(text), i18nMessage: text };
}

/** `message` in English plus the marked text. */
export function translatableMessage(...text: MarkedText): {
  readonly message: string;
  readonly i18nMessage: MarkedText;
} {
  return { message: markedTextEnglish(text), i18nMessage: text };
}

function errorI18nMessage(error: unknown): MarkedText | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  if ("i18nMessage" in error && isMarkedText(error.i18nMessage)) return error.i18nMessage;
  return error instanceof Error ? contractErrorText(error) : undefined;
}

/**
 * What to show for an error, for state that outlives a language switch: its marked text or, for
 * an error from contracts, the table's. Otherwise its non-empty `message`, otherwise null.
 */
export function errorMarkedText(error: unknown): MarkedText | null {
  const text = errorI18nMessage(error);
  if (text !== undefined) return text;
  if (typeof error !== "object" || error === null || !("message" in error)) return null;
  return typeof error.message === "string" && error.message.trim().length > 0
    ? [error.message]
    : null;
}

/** `errorMarkedText` in the active language. */
export function errorDisplayMessage(error: unknown, resolve: M = mFallback): string | null {
  const text = errorMarkedText(error);
  return text === null ? null : resolveMarkedText(text, resolve);
}

/**
 * A failure the server recorded as plain text, such as why a scheduled run did not start, in the
 * active language. Text the table does not know shows as sent.
 */
export function serverFailureText(sent: string, resolve: M = mFallback): string {
  return resolveMarkedText(serverText(sent), resolve);
}

/**
 * A thrown `Error`'s text in the active language, its plain `message` (even empty) when it has no
 * marked text, and null for anything that is not an `Error`.
 */
export function thrownErrorMessage(error: unknown, resolve: M = mFallback): string | null {
  if (!(error instanceof Error)) return null;
  const text = errorI18nMessage(error);
  return text === undefined ? error.message : resolveMarkedText(text, resolve);
}

/** Carries another error's message, and its marked text when it has one, into `detail`. */
export function detailFromError(error: { readonly message: string }): {
  readonly detail: string;
  readonly i18nMessage?: MarkedText;
} {
  const text = errorI18nMessage(error);
  return text === undefined
    ? { detail: error.message }
    : { detail: error.message, i18nMessage: text };
}

/** Carries another error's message, and its marked text when it has one, into `message`. */
export function messageFromError(error: { readonly message: string }): {
  readonly message: string;
  readonly i18nMessage?: MarkedText;
} {
  const text = errorI18nMessage(error);
  return text === undefined
    ? { message: error.message }
    : { message: error.message, i18nMessage: text };
}

/** A plain `Error` whose `message` stays English and that carries its marked text. */
export function translatableError(
  ...text: MarkedText
): Error & { readonly i18nMessage: MarkedText } {
  return Object.assign(new Error(markedTextEnglish(text)), { i18nMessage: text });
}
