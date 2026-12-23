import * as Schema from "effect/Schema";
import type { PreviewFailureCode } from "./previewFailureMessages";

/** A preview failure that crosses a worker boundary. The window puts the code into words. */
export type PreviewFailure = {
  readonly code: PreviewFailureCode;
  readonly sizeBytes?: number | undefined;
};

/** Thrown where catalogs are not loaded (workers); the window shows `previewFailureText`. */
export class PreviewError extends Schema.TaggedError<PreviewError>()("PreviewError", {
  code: Schema.declare((value: unknown): value is PreviewFailureCode => typeof value === "string"),
  sizeBytes: Schema.optional(Schema.Number),
}) {}

const isPreviewError = Schema.is(PreviewError);

export function previewFailure(cause: unknown, fallback: PreviewFailureCode): PreviewFailure {
  return isPreviewError(cause)
    ? { code: cause.code, sizeBytes: cause.sizeBytes }
    : { code: fallback };
}
