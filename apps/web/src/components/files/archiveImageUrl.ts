import { filePreviewKind } from "@t3tools/shared/filePreview";
import { isSvgAttachment } from "@t3tools/shared/image";
import * as Base64 from "effect/encoding/Base64";

/** Chromium leaves a frame blank when its address, here the whole page in Base64, passes 2 MiB. */
export const LOCAL_PAGE_MAX_BYTES = 1_500_000;

/**
 * A file that can hold a script gets a `data:` address, which has no origin wherever it is opened.
 * A `blob:` address has the app's origin as soon as it is opened outside a sandboxed frame.
 */
export async function localFileUrl(
  file: Blob,
  described: { readonly name: string; readonly mimeType: string },
): Promise<{ readonly url: string; readonly revoke: () => void }> {
  const mimeType = isSvgAttachment(described)
    ? "image/svg+xml"
    : filePreviewKind(described) === "html" && file.size <= LOCAL_PAGE_MAX_BYTES
      ? "text/html;charset=utf-8"
      : null;
  if (mimeType !== null) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    return { url: `data:${mimeType};base64,${Base64.encode(bytes)}`, revoke: () => undefined };
  }
  const url = URL.createObjectURL(file);
  return { url, revoke: () => URL.revokeObjectURL(url) };
}
