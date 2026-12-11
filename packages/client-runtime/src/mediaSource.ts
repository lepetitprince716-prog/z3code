import type { AssetResource, ThreadId } from "@t3tools/contracts";
import {
  audioMimeTypeFromExtension,
  mediaMimeTypeFromExtension,
} from "@t3tools/shared/mediaPreview";

import { markdownImageSourceFragment } from "./markdownImages.ts";
import { fileBasename } from "@t3tools/shared/path";
import { splitFilePathPosition } from "@t3tools/shared/fileLinks";
import {
  mediaFileReference,
  mediaReferenceFileName,
  type MediaReference,
} from "./mediaReference.ts";

export type MediaSourceResource = Extract<AssetResource, { readonly _tag: "media-file" }>;

export type ResolvedMediaSource = {
  readonly kind: "image" | "video";
  readonly mimeType: string;
  readonly name: string;
  readonly reference: MediaReference;
  readonly srcFragment: string;
} & (
  | {
      readonly access: "environment";
      readonly resource: MediaSourceResource;
    }
  | {
      readonly access: "unavailable";
    }
);

export interface ResolveMediaSourceInput {
  readonly threadId: ThreadId | undefined;
  readonly workspaceRoot?: string | null | undefined;
  readonly resolvedFilePath: string;
  /** Image syntax can target an endpoint without a recognizable extension. */
  readonly imageEmbed?: boolean | undefined;
}

export function resolveMediaSource(
  source: string,
  input: ResolveMediaSourceInput,
): ResolvedMediaSource | null {
  const path = splitFilePathPosition(input.resolvedFilePath).path;
  // Local paths have already been decoded. Do not interpret literal #, ?, or % characters again.
  const basename = fileBasename(path);
  const extensionIndex = basename.lastIndexOf(".");
  const detectedMimeType =
    extensionIndex < 0
      ? null
      : (mediaMimeTypeFromExtension(basename.slice(extensionIndex)) ??
        audioMimeTypeFromExtension(basename.slice(extensionIndex)));
  const mimeType = detectedMimeType ?? (input.imageEmbed ? "image/*" : null);
  if (mimeType === null || mimeType.startsWith("audio/")) return null;
  const kind = mimeType.startsWith("video/") ? "video" : "image";

  const reference = mediaFileReference(path, input.workspaceRoot);
  const name = mediaReferenceFileName(reference) || basename || kind;
  const common = {
    kind,
    mimeType,
    name,
    reference,
    srcFragment: markdownImageSourceFragment(source),
  } as const;

  if (input.threadId === undefined) return { ...common, access: "unavailable" };
  return {
    ...common,
    access: "environment",
    resource: {
      _tag: "media-file",
      threadId: input.threadId,
      path,
    },
  };
}
