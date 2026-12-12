import {
  audioMimeTypeFromExtension,
  isWorkspaceImagePreviewPath,
  mediaMimeTypeFromExtension,
} from "./mediaPreview.ts";
export {
  isWorkspaceAudioPreviewPath,
  isWorkspaceImagePreviewPath,
  mediaKindFromPath,
  mediaMimeTypeFromExtension,
} from "./mediaPreview.ts";
import { GENERIC_MIME_TYPES } from "./image.ts";
import { createLegacyTextEncodingDetector, type LegacyTextEncoding } from "./legacyTextEncoding.ts";
export { createLegacyTextEncodingDetector, type LegacyTextEncoding } from "./legacyTextEncoding.ts";
import { videoMimeType } from "./video.ts";

export type FilePreviewKind =
  | "image"
  | "video"
  | "audio"
  | "html"
  | "markdown"
  | "mermaid"
  | "text"
  | "unsupported";

export function hasUnsupportedPreviewExtension(name: string): boolean {
  return /\.(?:pdf|docx|pptx|xlsx|odt|ods|odp|rtf|epub|ipynb|ttf|otf|woff2?|hei[cf]|tiff?|zip|jar|tar|gz|tgz|dmg|sqlite3?|db)$/i.test(
    name,
  );
}

export function filePreviewKind(file: {
  readonly name: string;
  readonly mimeType?: string;
}): FilePreviewKind {
  const mime = file.mimeType?.split(";", 1)[0]?.trim().toLowerCase() ?? "";
  const name = file.name.toLowerCase();
  const extension = name.slice(name.lastIndexOf("."));
  if (hasUnsupportedPreviewExtension(name) || /^image\/(?:hei[cf]|tiff?)$/.test(mime))
    return "unsupported";
  const generic = !mime || GENERIC_MIME_TYPES.has(mime) || mime === "text/plain";
  if (mime === "text/html") return "html";
  if (mime === "text/markdown" || mime === "text/x-markdown") return "markdown";
  // Linux's MIME database assigns .mdx to Sega 32X ROMs; text decoding still rejects binary bytes.
  if (extension === ".mdx" && mime === "application/x-genesis-32x-rom") return "markdown";
  if (mime === "text/vnd.mermaid") return "mermaid";
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/") && !generic) return "video";
  if (mime.startsWith("audio/")) return "audio";
  if (generic) {
    if (/^\.html?$/.test(extension)) return "html";
    if (/^\.(md|markdown|mdown|mkd|mdx)$/.test(extension)) return "markdown";
    if (/^\.(mmd|mermaid)$/.test(extension)) return "mermaid";
    const media = mediaMimeTypeFromExtension(extension);
    if (media?.startsWith("image/")) return "image";
    if (media?.startsWith("video/")) return "video";
    if (audioMimeTypeFromExtension(extension) !== null) return "audio";
    if (
      /^\.(txt|log|json|jsonc|jsonl|ndjson|yaml|yml|toml|ini|conf|config|env|csv|tsv|xml|css|scss|sass|less|js|jsx|mjs|cjs|ts|tsx|mts|cts|py|pyi|rb|go|rs|swift|kt|kts|java|c|h|cc|cpp|hpp|cs|php|sh|bash|zsh|fish|sql|graphql|gql|vue|svelte|r|lua|ex|exs|erl|hs|clj|dart|diff|patch|lock|properties|gradle|ps1|bat|cmd)$/.test(
        extension,
      ) ||
      /^(dockerfile|makefile|gemfile|rakefile|license|readme|\.gitignore|\.gitattributes|\.editorconfig|\.env)(\.|$)/i.test(
        name.split(/[\\/]/).at(-1) ?? "",
      )
    )
      return "text";
  }
  if (
    mime.startsWith("text/") ||
    (extension === ".tsx" && mime === "application/x-tiled-tsx") ||
    // Windows labels .csv files as Excel sheets when Excel is installed.
    (extension === ".csv" && mime === "application/vnd.ms-excel") ||
    /^(application\/(json|.*\+json|xml|.*\+xml|javascript|x-javascript|yaml|x-yaml|toml|sql|typescript|x-shellscript|x-ruby|x-php|x-perl|x-awk|x-csh|x-fishscript|x-powershell|x-bat|vnd\.dart))$/.test(
      mime,
    )
  )
    return "text";
  return "unsupported";
}

export const FILE_TEXT_PREVIEW_MAX_BYTES = 1024 * 1024;

// Hermes lacks the legacy decoders, so mobile installs a TextDecoder polyfill; any other runtime
// without them keeps the UTF-8-only error.
function decodeBoundedText(bounded: Uint8Array, truncated: boolean) {
  // `stream` drops a multi-byte character the byte cap cut in half instead of failing on it.
  const decode = (encoding: "utf-8" | LegacyTextEncoding) =>
    new TextDecoder(encoding, { fatal: true }).decode(bounded, { stream: truncated });
  try {
    return decode("utf-8");
  } catch {}
  try {
    const detector = createLegacyTextEncodingDetector();
    detector.push(bounded);
    return decode(detector.encoding());
  } catch {
    return null;
  }
}

export function decodeFilePreviewText(bytes: Uint8Array, truncated = false) {
  const bounded = bytes.subarray(0, FILE_TEXT_PREVIEW_MAX_BYTES);
  if (bounded.some((byte) => byte === 0))
    throw new Error("This file contains binary data and cannot be shown as text.");
  const isTruncated = truncated || bytes.length > bounded.length;
  const text = decodeBoundedText(bounded, isTruncated);
  if (text === null)
    throw new Error("This file is not UTF-8 text. Open it in another app to view its contents.");
  return { text, truncated: isTruncated };
}

export const WORKSPACE_BROWSER_PREVIEW_EXTENSIONS = [".htm", ".html"] as const;

// Signed asset URLs need a server-chosen content type even without a viewer in the web app.
const ASSET_MIME_TYPE_BY_EXTENSION = new Map([
  [".htm", "text/html"],
  [".html", "text/html"],
  [".pdf", "application/pdf"],
  [".ttf", "font/ttf"],
  [".otf", "font/otf"],
  [".woff", "font/woff"],
  [".woff2", "font/woff2"],
  [".zip", "application/zip"],
  [".jar", "application/java-archive"],
  [".tar", "application/x-tar"],
  [".gz", "application/gzip"],
  [".tgz", "application/gzip"],
  [".dmg", "application/x-apple-diskimage"],
  [".sqlite", "application/vnd.sqlite3"],
  [".sqlite3", "application/vnd.sqlite3"],
  [".db", "application/vnd.sqlite3"],
  [".docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  [".xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
  [".pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation"],
  [".odt", "application/vnd.oasis.opendocument.text"],
  [".ods", "application/vnd.oasis.opendocument.spreadsheet"],
  [".odp", "application/vnd.oasis.opendocument.presentation"],
  [".rtf", "application/rtf"],
  [".epub", "application/epub+zip"],
  [".ipynb", "application/x-ipynb+json"],
]);

export function hostPreviewMimeTypeFromExtension(extension: string): string | null {
  if (!/^\.[a-z0-9-]+$/i.test(extension)) return null;
  return (
    mediaMimeTypeFromExtension(extension) ??
    audioMimeTypeFromExtension(extension) ??
    ASSET_MIME_TYPE_BY_EXTENSION.get(extension.toLowerCase()) ??
    null
  );
}

function hasPreviewExtension(path: string, extensions: ReadonlyArray<string>): boolean {
  const literalPath = path.toLowerCase();
  return extensions.some((extension) => literalPath.endsWith(extension));
}

export function isWorkspaceBrowserPreviewPath(path: string): boolean {
  return hasPreviewExtension(path, WORKSPACE_BROWSER_PREVIEW_EXTENSIONS);
}

/** File viewers receive literal filesystem paths, not Markdown URLs. */
export function isWorkspaceVideoPreviewPath(path: string): boolean {
  return videoMimeType({ name: path, mimeType: "" }) !== null;
}

export function isWorkspacePreviewEntryPath(path: string): boolean {
  const extension = /\.[^./\\]+$/.exec(path)?.[0];
  return (
    isWorkspaceImagePreviewPath(path) ||
    (extension !== undefined && ASSET_MIME_TYPE_BY_EXTENSION.has(extension.toLowerCase()))
  );
}
