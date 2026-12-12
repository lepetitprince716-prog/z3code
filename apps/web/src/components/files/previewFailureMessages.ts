import { msg } from "gt-react";

import { m, type MessageResolver } from "~/i18n/messages";

import type { PreviewFailure } from "./previewFailure";

const PREVIEW_FAILURE_MESSAGES = {
  "document-unavailable": msg("This file is unavailable."),
  "document-too-large": msg("This file is too large to preview."),
  "read-failed": msg("Could not read this file."),
  "text-binary": msg("This file contains binary data."),
  "text-not-utf8": msg("This file is not UTF-8 text. Open it in another app to view its contents."),
  "text-line-too-long": msg("A line or record exceeds the 1 MB preview limit."),
  "text-too-many-rows": msg("Text previews support up to 5 million rows."),
  "text-download-incomplete": msg("The file download was incomplete. Close it and try again."),
  "text-copy-before-loaded": msg("Wait for the file to finish loading before copying."),
} as const;

export type PreviewFailureCode = keyof typeof PREVIEW_FAILURE_MESSAGES;

export function previewFailureText(failure: PreviewFailure, resolve: MessageResolver = m): string {
  return failure.code ? resolve(PREVIEW_FAILURE_MESSAGES[failure.code]) : failure.message;
}
