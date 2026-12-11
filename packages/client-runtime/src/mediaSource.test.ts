import { ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { resolveMediaSource } from "./mediaSource.ts";

const threadId = ThreadId.make("thread-1");

describe("resolveMediaSource", () => {
  it.each([
    "https://example.invalid/tone.mp3",
    "https://example.invalid/clip%20one%2520%2Emp4?signature=a%2fb#t=2",
    "//example.invalid/render?id=42",
  ])("keeps remote URL %s out of the media viewer", (href) => {
    expect(resolveMediaSource(href, { threadId })).toBeNull();
    expect(resolveMediaSource(href, { threadId, imageEmbed: true })).toBeNull();
  });

  it("keeps inline video and its playback fragment", () => {
    const uri = "data:video/mp4;base64,AA==#t=2";
    expect(resolveMediaSource(uri, { threadId })).toEqual({
      kind: "video",
      mimeType: "video/mp4",
      name: "video",
      srcFragment: "#t=2",
      access: "direct",
      uri,
    });
  });

  describe("host paths", () => {
    it.each(["tone.wav"])("keeps workspace audio %s out of the image fallback", (path) => {
      expect(resolveMediaSource(path, { threadId, imageEmbed: true })).toBeNull();
      expect(
        resolveMediaSource("authored.wav", {
          threadId,
          imageEmbed: true,
          resolvedFilePath: path,
        }),
      ).toBeNull();
    });

    it.each([["/tmp/frame%23one.png:12", "/tmp/frame#one.png"]])(
      "resolves %s through the environment",
      (href, path) => {
        expect(resolveMediaSource(href, { threadId, workspaceRoot: "/repo" })).toEqual({
          kind: "image",
          mimeType: "image/png",
          name: path.split(/[\\/]/).at(-1),
          reference: { kind: "file", path },
          srcFragment: "",
          access: "environment",
          resource: { _tag: "media-file", threadId, path },
        });
      },
    );

    it("joins relative paths to the workspace and records the relative reference", () => {
      expect(
        resolveMediaSource("screens/logo.svg?v=2#mark", { threadId, workspaceRoot: "/repo" }),
      ).toEqual({
        kind: "image",
        mimeType: "image/svg+xml",
        name: "logo.svg",
        reference: {
          kind: "file",
          path: "/repo/screens/logo.svg",
          relativePath: "screens/logo.svg",
        },
        srcFragment: "#mark",
        access: "environment",
        resource: { _tag: "media-file", threadId, path: "/repo/screens/logo.svg", hostOnly: true },
      });
    });
  });
});
