#!/usr/bin/env node
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { Command, Flag } from "effect/cli";
import * as Config from "effect/Config";
import * as Console from "effect/Console";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as NodeModule from "node:module";

import workspace from "../package.json" with { type: "json" };
import mit from "../third-party-licenses/spdx/v3.28.0/MIT.json" with { type: "json" };

class PackagingError extends Schema.TaggedError<
  PackagingError,
  { readonly brand: unique symbol }
>()("PackagingError", {
  message: Schema.String,
}) {}

const targets = ["darwin-arm64", "linux-x64", "linux-arm64", "win32-x64"] as const;
type Target = (typeof targets)[number];

export function runtimePackages(target: Target) {
  const fff = target.startsWith("linux-") ? `${target}-gnu` : target;
  const ffi = target === "win32-x64" ? `${target}-msvc` : fff;
  return [
    { name: "undici", files: ["LICENSE", "index.js", "index-fetch.js", "lib"] },
    { name: "node-pty", files: ["LICENSE", "lib", `prebuilds/${target}`] },
    { name: "ffi-rs", files: ["LICENSE", "index.js"] },
    { name: "@ff-labs/fff-node", files: ["dist/index.js", "dist/index.cjs"] },
    { name: `@yuuang/ffi-rs-${ffi}`, owner: "ffi-rs", files: [`ffi-rs.${ffi}.node`] },
    {
      name: `@ff-labs/fff-bin-${fff}`,
      owner: "@ff-labs/fff-node",
      files: [
        target === "win32-x64"
          ? "fff_c.dll"
          : target === "darwin-arm64"
            ? "libfff_c.dylib"
            : "libfff_c.so",
      ],
    },
  ];
}

const run = Effect.fn("portable.run")(function* (command: ChildProcess.StandardCommand) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const child = yield* spawner.spawn(command);
  const [code, output] = yield* Effect.all(
    [child.exitCode, Stream.mkString(Stream.decodeText(child.stdout))],
    { concurrency: 2 },
  );
  if (code !== 0)
    return yield* new PackagingError({ message: `${command.command} exited with ${code}.` });
  return output.trim();
}, Effect.scoped);

export const archiveFiles = Effect.fn("portable.archiveFiles")(function* (directory: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const directories = [""];
  const files: string[] = [];
  for (const prefix of directories) {
    for (const entry of yield* fs.readDirectoryEntries(path.join(directory, prefix))) {
      const name = prefix + entry.name;
      // The server reads Vite's manifest to set immutable cache headers on hashed assets.
      if (entry.name.startsWith(".") && name !== "dist/client/.vite") continue;
      if (/\.(map|pdb|dSYM)$/.test(entry.name)) continue;
      if (entry.type === "Directory") directories.push(`${name}/`);
      else if (entry.type === "File") files.push(name);
      else return yield* new PackagingError({ message: `Expected a regular file: ${name}` });
    }
  }
  return files.sort();
});

const stageDependencies = Effect.fn("portable.stageDependencies")(function* (
  root: string,
  dest: string,
  target: Target,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const server = NodeModule.createRequire(path.join(root, "apps/server/package.json"));
  for (const { name, owner, files } of runtimePackages(target)) {
    const source = yield* Effect.try({
      try: () => {
        // pnpm links each native package to its owner, not to the workspace root.
        const from = owner
          ? NodeModule.createRequire(server.resolve(`${owner}/package.json`))
          : server;
        return path.dirname(from.resolve(`${name}/package.json`));
      },
      catch: () =>
        new PackagingError({
          message: `Missing ${name} for ${target}. Install from the lockfile on this platform, including optional dependencies.`,
        }),
    });
    for (const file of ["package.json", ...files]) {
      const to = path.join(dest, "node_modules", name, file);
      yield* fs.makeDirectory(path.dirname(to), { recursive: true });
      yield* fs.copy(path.join(source, file), to);
    }
  }
});

const decodeCargoMessage = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.Struct({ reason: Schema.String, manifest_path: Schema.optionalKey(Schema.String) }),
  ),
);

// Cargo.lock also includes crates for other operating systems. Use the actual build graph.
const monitorNotices = Effect.fn("portable.monitorNotices")(function* (messages: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const crates = new Map<string, string>();
  for (const line of messages.split("\n")) {
    const message = yield* decodeCargoMessage(line);
    if (message.reason !== "compiler-artifact" || !message.manifest_path) continue;
    const directory = path.dirname(message.manifest_path);
    const name = path.basename(directory);
    if (name !== "resource-monitor") crates.set(name, directory);
  }
  const notices: string[] = [];
  for (const name of [...crates.keys()].sort()) {
    const directory = crates.get(name)!;
    notices.push(name);
    // The objc2 workspace declares MIT but doesn't include the text in its published crates.
    if (name.startsWith("objc2-") || name.startsWith("dispatch2-")) {
      notices.push(mit.licenseText.replace("<year> <copyright holders>", "The objc2 contributors"));
      continue;
    }
    const licenses = (yield* fs.readDirectory(directory)).filter((file) =>
      /^license(-mit|-unicode)?$/i.test(file),
    );
    if (!licenses.length)
      return yield* new PackagingError({ message: `Missing license for ${name}.` });
    for (const file of licenses.sort())
      notices.push(yield* fs.readFileString(path.join(directory, file)));
  }
  return notices.join("\n\n");
});

const launcher = `#!/bin/sh
set -eu
dir=$(CDPATH= cd -P "$(dirname "$0")" && pwd)
export Z3CODE_CLI_PATH="$dir/z3code"
exec "$dir/bin/node" "$dir/dist/bin.mjs" "$@"
`;
const windowsLauncher = `@echo off
setlocal
set "Z3CODE_CLI_PATH=%~f0"
"%~dp0bin\\node.exe" "%~dp0dist\\bin.mjs" %*
`.replaceAll("\n", "\r\n");

export const packagePortable = Effect.fn("portable.package")(function* ({
  output,
}: {
  output: string;
}) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* path.fromFileUrl(new URL("..", import.meta.url));
  const platform = yield* HostProcess.Platform;
  const arch = yield* HostProcess.Architecture;
  const target = targets.find((id) => id === `${platform}-${arch}`);
  if (!target || (platform === "linux" && (yield* HostProcess.LinuxLibc) !== "gnu")) {
    return yield* new PackagingError({
      message: `Build on ${targets.join(", ")} (glibc on Linux).`,
    });
  }
  if (process.versions.node !== workspace.engines.node) {
    return yield* new PackagingError({
      message: `Use the Node.js ${workspace.engines.node} binary distribution.`,
    });
  }
  const windows = platform === "win32";
  const exe = windows ? ".exe" : "";
  const out = path.resolve(output);
  const options = { cwd: root, stderr: "inherit" } as const;
  const revision = yield* run(ChildProcess.make("git", ["rev-parse", "HEAD"], options));
  yield* fs.makeDirectory(out, { recursive: true });
  const temp = yield* fs.makeTempDirectoryScoped({ directory: out, prefix: ".portable-" });
  const stage = path.join(temp, "stage");
  const bin = path.join(stage, "bin");
  const node = path.join(bin, `node${exe}`);
  yield* fs.makeDirectory(bin, { recursive: true });
  yield* fs.copyFile(process.execPath, node);
  yield* fs.copyFile(
    path.resolve(path.dirname(process.execPath), windows ? "LICENSE" : "../LICENSE"),
    path.join(stage, "LICENSE.node"),
  );
  yield* fs.copyFile(path.join(root, "LICENSE"), path.join(stage, "LICENSE"));
  yield* fs.writeFileString(path.join(stage, "revision"), `${revision}\n`);
  yield* fs.writeFileString(
    path.join(stage, windows ? "z3code.cmd" : "z3code"),
    windows ? windowsLauncher : launcher,
    { mode: 0o755 },
  );
  yield* stageDependencies(root, stage, target);

  const staged = { cwd: stage, stderr: "inherit", stdin: "ignore" } as const;
  yield* run(
    ChildProcess.make(
      node,
      [
        "--no-global-search-paths",
        "--input-type=module",
        "-e",
        `
          import "undici";
          import "node-pty";
          import { FileFinder } from "@ff-labs/fff-node";
          FileFinder.ensureLoaded();
          if (process.platform === "win32") {
            const { loadNativeModule } = await import("node-pty/lib/utils.js");
            loadNativeModule("conpty");
            loadNativeModule("conpty_console_list");
          }
        `,
      ],
      staged,
    ),
  );

  yield* run(
    ChildProcess.make(process.execPath, ["node_modules/vite-plus/bin/vp", "run", "build"], {
      ...options,
      stdout: "inherit",
      extendEnv: true,
      env: {
        Z3CODE_BUNDLED_DEV: "0",
        Z3CODE_WEB_SOURCEMAP: "0",
        VITE_HTTP_URL: "",
        VITE_WS_URL: "",
      },
    }),
  );
  const dist = path.join(stage, "dist");
  yield* fs.copy(path.join(root, "apps/server/dist"), dist);
  yield* fs.access(path.join(dist, "client/index.html"));
  yield* fs.access(path.join(dist, "client/.vite/manifest.json"));
  yield* fs.access(path.join(dist, "client/third-party-licenses.json"));
  const version = yield* run(ChildProcess.make(node, ["dist/bin.mjs", "--version"], staged));
  if (!/^z3code v\d+\.\d+\.\d+$/.test(version)) {
    return yield* new PackagingError({ message: `Expected a stable release, got ${version}.` });
  }
  const name = `${version.replace(" ", "-")}-${target}`;

  // Rust panic locations can contain absolute paths even in stripped binaries.
  const cargoHome = yield* Config.String("CARGO_HOME").pipe(
    Config.withDefault(path.join(yield* HostProcess.HomeDirectory, ".cargo")),
  );
  const build = path.join(temp, "target");
  const messages = yield* run(
    ChildProcess.make(
      "cargo",
      [
        "build",
        "--message-format=json-render-diagnostics",
        "--frozen",
        "--release",
        "--manifest-path",
        "native/resource-monitor/Cargo.toml",
        "--target-dir",
        build,
      ],
      {
        ...options,
        extendEnv: true,
        env: {
          CARGO_ENCODED_RUSTFLAGS: [
            `--remap-path-prefix=${root}=.`,
            `--remap-path-prefix=${cargoHome}=cargo`,
          ].join("\x1f"),
        },
      },
    ),
  );
  yield* fs.writeFileString(path.join(stage, "LICENSE.monitor"), yield* monitorNotices(messages));
  const monitor = `t3-resource-monitor${exe}`;
  const monitorDir = path.join(dist, "resource-monitor");
  const binary = path.join(monitorDir, monitor);
  yield* fs.makeDirectory(monitorDir);
  yield* fs.copyFile(path.join(build, "release", monitor), binary);
  yield* run(ChildProcess.make(binary, [], staged));

  yield* fs.rename(stage, path.join(temp, name));
  const files = yield* archiveFiles(path.join(temp, name));
  yield* fs.writeFileString(
    path.join(temp, "files"),
    files.map((file) => `${name}/${file}\n`).join(""),
  );
  const archive = `${name}.tar.gz`;
  const owner =
    platform === "linux"
      ? ["--owner=0", "--group=0", "--numeric-owner"]
      : ["--uid=0", "--gid=0", "--uname=root", "--gname=root"];
  yield* run(
    ChildProcess.make("tar", ["-czf", archive, "--format=ustar", ...owner, "-T", "files"], {
      cwd: temp,
      stderr: "inherit",
      env: { COPYFILE_DISABLE: "1" },
      extendEnv: true,
    }),
  );
  const digest = yield* Digest.Digest;
  const hash = yield* digest.digestHex(Digest.sha256, yield* fs.readFile(path.join(temp, archive)));
  yield* fs.rename(path.join(temp, archive), path.join(out, archive));
  yield* fs.writeFileString(path.join(out, `${archive}.sha256`), `${hash}  ${archive}\n`);
  yield* Console.log(`${files.length} files in ${path.join(out, archive)}\n${hash}  ${archive}`);
}, Effect.scoped);

const command = Command.make(
  "package-portable",
  {
    output: Flag.String("output").pipe(Flag.withDefault("build/portable")),
  },
  packagePortable,
).pipe(Command.withDescription("Build and check a portable z3code archive for this machine."));

if (import.meta.main) {
  Command.run(command, { version: "0.0.0" }).pipe(
    Effect.provide([NodeServices.layer, NodeCrypto.layer]),
    NodeRuntime.runMain,
  );
}
