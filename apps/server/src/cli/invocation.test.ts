import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import packageJson from "../../package.json" with { type: "json" };

import { resolveHostCliCommand, resolveServerInstallation } from "./invocation.ts";

it.layer(NodeServices.layer)("host CLI commands", (it) => {
  const hostCommand = (input: {
    readonly node: string;
    readonly entry: string;
    readonly path?: string;
    readonly env?: Record<string, string>;
    readonly args?: ReadonlyArray<string>;
  }) =>
    resolveHostCliCommand("pair", input.args).pipe(
      Effect.map(({ command }) => command),
      Effect.provideService(HostProcess.ExecutablePath, input.node),
      Effect.provideService(HostProcess.Arguments, [input.node, input.entry]),
      Effect.provideService(HostProcess.Platform, "linux"),
      Effect.provideService(HostProcess.Environment, { PATH: input.path ?? "", ...input.env }),
    );

  const pathWithCli = Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const bin = yield* fs.makeTempDirectoryScoped();
    yield* fs.writeFileString(path.join(bin, "z3code"), "#!/bin/sh\n", { mode: 0o755 });
    return bin;
  });

  it.effect("uses the same package runner or installed command for pairing", () =>
    Effect.gen(function* () {
      const npx = "/home/user/.npm/_npx/abc/node_modules/z3code/dist/bin.mjs";
      expect(yield* hostCommand({ node: "/usr/bin/node", entry: npx })).toBe("npx z3code pair");
      expect(
        yield* hostCommand({ node: "/home/user/.nvm/versions/node/v24/bin/node", entry: npx }),
      ).toBe("npx z3code pair");
      expect(
        yield* hostCommand({
          node: "/home/user/.local/node/bin/node",
          entry: "/home/user/.local/lib/node_modules/z3code/dist/bin.mjs",
          path: yield* pathWithCli,
        }),
      ).toBe("z3code pair");
    }),
  );

  it.effect("names this install's launcher when z3code is not on PATH", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const home = yield* fs.makeTempDirectoryScoped();
      const shim = path.join(home, ".local bin", "z3code");
      yield* fs.makeDirectory(path.dirname(shim), { recursive: true });
      yield* fs.writeFileString(shim, "#!/bin/sh\n", { mode: 0o755 });
      const installed = {
        node: "/opt/z3code/bin/node",
        entry: "/opt/z3code/dist/bin.mjs",
        env: { Z3CODE_CLI_PATH: shim },
      };

      expect(yield* hostCommand(installed)).toBe(`'${shim}' pair`);

      // An unrelated `z3code` on PATH, such as an older npm global, is another install's CLI.
      expect(yield* hostCommand({ ...installed, path: yield* pathWithCli })).toBe(`'${shim}' pair`);

      // The link the app installs onto PATH leads to its own launcher, so plain `z3code` is right.
      const linked = yield* fs.makeTempDirectoryScoped();
      yield* fs.symlink(shim, path.join(linked, "z3code"));
      expect(yield* hostCommand({ ...installed, path: linked })).toBe("z3code pair");

      // A global npm launcher runs the downloaded executable; PATH's `z3code` is that launcher.
      const prefix = path.join(home, "npm");
      const npmLauncher = path.join(prefix, "lib/node_modules/z3code/bin/z3code.mjs");
      yield* fs.makeDirectory(path.dirname(npmLauncher), { recursive: true });
      yield* fs.makeDirectory(path.join(prefix, "bin"));
      yield* fs.writeFileString(npmLauncher, "", { mode: 0o755 });
      yield* fs.writeFileString(
        path.join(prefix, "lib/node_modules/z3code/package.json"),
        `{"name":"z3code","version":"${packageJson.version}"}`,
      );
      yield* fs.symlink(npmLauncher, path.join(prefix, "bin/z3code"));
      expect(
        yield* hostCommand({
          node: "/home/user/.z3code/runtime/versions/1.0.0/z3code",
          entry: "/home/user/.z3code/runtime/versions/1.0.0/z3code",
          path: path.join(prefix, "bin"),
          env: { Z3CODE_NPM_LAUNCHER_PATH: npmLauncher },
        }),
      ).toBe("z3code pair");

      expect(
        yield* hostCommand({ ...installed, env: { Z3CODE_CLI_PATH: path.join(home, "gone") } }),
      ).toBe("z3code pair");
    }),
  );
});

it.layer(NodeServices.layer)("manual server installation ownership", (it) => {
  it.effect("recognizes runner caches for script packages and the npm launcher", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped();
      const executable = path.join(root, ".z3code/runtime/versions/1.0.0/z3code");
      yield* fs.makeDirectory(path.dirname(executable), { recursive: true });
      yield* fs.writeFileString(executable, "");
      for (const [relative, kind] of [
        ["npm/_npx/hash/node_modules/z3code/dist/bin.mjs", "npx"],
        ["npm/_npx/hash/node_modules/z3code/bin/z3code.mjs", "npx"],
        ["pnpm/dlx/hash/node_modules/z3code/dist/bin.mjs", "pnpm-dlx"],
        [".bun/install/cache/z3code/dist/bin.mjs", "bunx"],
      ] as const) {
        const entry = path.join(root, relative);
        yield* fs.makeDirectory(path.dirname(entry), { recursive: true });
        yield* fs.writeFileString(entry, "");
        yield* fs.writeFileString(
          path.join(path.dirname(entry), "../package.json"),
          `{"name":"z3code","version":"${packageJson.version}","bin":{"z3code":"./bin/z3code.mjs"}}`,
        );
        const launchedBy = entry.endsWith("z3code.mjs");
        const installation = yield* resolveServerInstallation.pipe(
          Effect.provideService(HostProcess.Arguments, [launchedBy ? executable : "node", entry]),
          Effect.provideService(HostProcess.ExecutablePath, executable),
          Effect.provideService(
            HostProcess.Environment,
            launchedBy ? { Z3CODE_NPM_LAUNCHER_PATH: entry } : {},
          ),
        );
        expect(installation).toEqual({ kind });
      }
    }),
  );

  it.effect("requires the npm prefix's bin to point to the running package", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped();
      const prefix = path.join(root, "bunx-tools");
      const packageRoot = path.join(prefix, "lib/node_modules/z3code");
      const entry = path.join(packageRoot, "dist/bin.mjs");
      const globalBin = path.join(prefix, "bin/z3code");
      yield* fs.makeDirectory(path.dirname(entry), { recursive: true });
      yield* fs.makeDirectory(path.dirname(globalBin), { recursive: true });
      yield* fs.writeFileString(entry, "");
      yield* fs.writeFileString(
        path.join(packageRoot, "package.json"),
        '{"name":"z3code","version":"0.0.45","bin":{"z3code":"./dist/bin.mjs"}}',
      );
      const resolve = resolveServerInstallation.pipe(
        Effect.provideService(HostProcess.Arguments, ["node", entry]),
        Effect.provideService(HostProcess.Platform, "linux"),
      );
      expect(yield* resolve).toBeNull();
      yield* fs.symlink(entry, globalBin);
      expect(yield* resolve).toEqual({ kind: "npm-global", prefix });
      yield* fs.remove(globalBin);
      yield* fs.writeFileString(globalBin, "an unrelated z3code command");
      expect(yield* resolve).toBeNull();
      expect(yield* resolve.pipe(Effect.provideService(HostProcess.Platform, "win32"))).toBeNull();
    }),
  );
});
