import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import server from "../apps/server/package.json" with { type: "json" };
import { selectCliRuntimeExternalDependencies } from "./lib/cli-external-packages.ts";
import { archiveFiles, runtimePackages } from "./package-portable.ts";

it("ships every server external with only the native libraries of the target", () => {
  const externals = Object.keys(selectCliRuntimeExternalDependencies(server.dependencies)).sort();
  for (const [target, fff, ffi] of [
    ["darwin-arm64", "darwin-arm64", "darwin-arm64"],
    ["linux-x64", "linux-x64-gnu", "linux-x64-gnu"],
    ["linux-arm64", "linux-arm64-gnu", "linux-arm64-gnu"],
    ["win32-x64", "win32-x64", "win32-x64-msvc"],
  ] as const) {
    const packages = runtimePackages(target);
    assert.deepStrictEqual(
      packages.map(({ name }) => name).sort(),
      [...externals, `@ff-labs/fff-bin-${fff}`, `@yuuang/ffi-rs-${ffi}`].sort(),
    );
    const pty = packages.find(({ name }) => name === "node-pty");
    assert.deepStrictEqual(
      pty?.files.filter((file) => file.startsWith("prebuilds")),
      [`prebuilds/${target}`],
    );
  }
});

it.layer(NodeServices.layer)("portable archive", (it) => {
  it.effect("keeps native helpers and the web app but leaves debug files out of the archive", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const stage = yield* fs.makeTempDirectoryScoped();
      for (const file of [
        "dist/client/.vite/manifest.json",
        "dist/client/assets/app.js.map",
        "dist/client/assets/app.js",
        "dist/bin.mjs.map",
        "dist/bin.mjs",
        "node_modules/pty/conpty.node",
        "node_modules/pty/conpty.pdb",
        "bin/node.dSYM/Contents/Info.plist",
        "bin/node",
        "bin/._node",
      ]) {
        const location = path.join(stage, file);
        yield* fs.makeDirectory(path.dirname(location), { recursive: true });
        yield* fs.writeFileString(location, "");
      }
      assert.deepStrictEqual(yield* archiveFiles(stage), [
        "bin/node",
        "dist/bin.mjs",
        "dist/client/.vite/manifest.json",
        "dist/client/assets/app.js",
        "node_modules/pty/conpty.node",
      ]);
    }),
  );
});
