import { ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { resolveMediaSource } from "./mediaSource.ts";

const threadId = ThreadId.make("thread-1");

describe("resolveMediaSource", () => {
  describe("host paths", () => {
    it.each(["tone.wav"])("keeps workspace audio %s out of the image fallback", (path) => {
      expect(
        resolveMediaSource(path, { threadId, imageEmbed: true, resolvedFilePath: path }),
      ).toBeNull();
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
        expect(
          resolveMediaSource(href, {
            threadId,
            workspaceRoot: "/repo",
            resolvedFilePath: `${path}:12`,
          }),
        ).toEqual({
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

    it("records the workspace-relative reference and fragment for a resolved path", () => {
      expect(
        resolveMediaSource("screens/logo.svg?v=2#mark", {
          threadId,
          workspaceRoot: "/repo",
          resolvedFilePath: "/repo/screens/logo.svg",
        }),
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
        resource: { _tag: "media-file", threadId, path: "/repo/screens/logo.svg" },
      });
    });
  });
});
