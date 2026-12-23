import { sha256 } from "@noble/hashes/sha2";
import * as Base64 from "effect/encoding/Base64";

/** The HTML parser normalizes line endings before applying a script hash. */
export function inlineScripts(html: string): string[] {
  const scripts: string[] = [];
  for (const [, attributes, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    if (body && !/\ssrc\s*=/i.test(attributes ?? "")) {
      scripts.push(body.replace(/\r\n?/g, "\n"));
    }
  }
  return scripts;
}

export function scriptHashes(html: string): string[] {
  return inlineScripts(html).map((script) =>
    Base64.encode(sha256(new TextEncoder().encode(script))),
  );
}

export function appContentSecurityPolicy(
  scriptHashes: readonly string[],
  workstationOrigins: readonly string[],
): string {
  const scripts = scriptHashes.map((hash) => `'sha256-${hash}'`);
  const destinations = workstationOrigins.flatMap((origin) => [
    origin,
    origin.replace(/^http/, "ws"),
  ]);
  return [
    "default-src 'none'",
    ["script-src 'self' 'wasm-unsafe-eval'", ...scripts].join(" "),
    "style-src 'self' 'unsafe-inline'",
    ["connect-src 'self'", ...destinations].join(" "),
    // An HTML file not sent yet is shown from a data: address, which has no origin.
    ["frame-src 'self' data:", ...workstationOrigins].join(" "),
    "worker-src 'self'",
    "manifest-src 'self'",
    ["img-src 'self' data: blob:", ...destinations].join(" "),
    ["media-src 'self' data: blob:", ...destinations].join(" "),
    "font-src 'self' data: blob:",
    "base-uri 'none'",
    "form-action 'none'",
    "object-src 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/** `pageOrigin` is the page that paired the session the file's link was issued to. */
export function attachmentContentSecurityPolicy(
  scriptHashes: readonly string[],
  pageOrigin?: string,
): string {
  return [
    "default-src 'none'",
    scriptHashes.length === 0
      ? "script-src 'none'"
      : `script-src ${scriptHashes.map((hash) => `'sha256-${hash}'`).join(" ")}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' data: blob:",
    "font-src 'self' data: blob:",
    // The app shows the page in a frame of its own, from this workstation or the one it is open on.
    pageOrigin === undefined ? "frame-ancestors 'self'" : `frame-ancestors 'self' ${pageOrigin}`,
    "sandbox allow-scripts allow-forms allow-popups allow-downloads",
  ].join("; ");
}
