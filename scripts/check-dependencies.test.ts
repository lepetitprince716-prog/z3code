import { describe, expect, it } from "vite-plus/test";

import {
  checkDependencies,
  dependencyListPath,
  featuresOfFiles,
  parseCargoLock,
  parseDependencyList,
  parsePnpmLock,
  runDependencyCheck,
  walkRuntimeClosure,
} from "./check-dependencies.ts";

const lockfile = `---
lockfileVersion: '9.0'

importers:

  .:
    packageManagerDependencies:
      pnpm:
        specifier: 12.0.0
        version: 12.0.0

---
lockfileVersion: '9.0'

importers:

  apps/server:
    dependencies:
      '@scope/client':
        specifier: ^1.0.0
        version: 1.0.0(peer-lib@2.0.0)
      shared:
        specifier: workspace:*
        version: link:../../packages/shared
    optionalDependencies:
      native-addon:
        specifier: 3.0.0
        version: 3.0.0
    devDependencies:
      test-runner:
        specifier: 9.0.0
        version: 9.0.0

  packages/shared:
    dependencies:
      tiny:
        specifier: 1.0.0
        version: 1.0.0
    devDependencies:
      build-tool:
        specifier: 1.0.0
        version: 1.0.0

packages:

  '@scope/client@1.0.0':
    resolution: {integrity: sha512-a}
    peerDependencies:
      peer-lib: '>=2'
      dev-server: '>=1'
    peerDependenciesMeta:
      dev-server:
        optional: true

  native-addon@3.0.0:
    resolution: {integrity: sha512-b}

  native-addon-linux-x64@3.0.0:
    resolution: {integrity: sha512-c}
    cpu: [x64]
    os: [linux]

  peer-lib@2.0.0:
    resolution: {integrity: sha512-d}

  string-width@4.2.3:
    resolution: {integrity: sha512-e}

  tiny@1.0.0:
    resolution: {integrity: sha512-f}

snapshots:

  '@scope/client@1.0.0(peer-lib@2.0.0)':
    dependencies:
      peer-lib: 2.0.0
      width-alias: string-width@4.2.3
    optionalDependencies:
      dev-server: 1.0.0

  native-addon@3.0.0:
    optionalDependencies:
      native-addon-linux-x64: 3.0.0

  native-addon-linux-x64@3.0.0:
    optional: true

  peer-lib@2.0.0: {}

  string-width@4.2.3: {}

  tiny@1.0.0: {}
`;

describe("check-dependencies", () => {
  describe("run-time closure", () => {
    const lock = parsePnpmLock(lockfile);
    const closure = walkRuntimeClosure(lock, ["apps/server"]);

    it("follows production, optional and workspace dependencies but not development ones", () => {
      expect(closure.map((pkg) => pkg.name).sort()).toEqual([
        "@scope/client",
        "native-addon",
        "native-addon-linux-x64",
        "peer-lib",
        "string-width",
        "tiny",
      ]);
    });

    it("follows required peers and aliases, and skips optional peers nothing else needs", () => {
      expect(closure.some((pkg) => pkg.name === "peer-lib")).toBe(true);
      expect(closure.some((pkg) => pkg.name === "string-width")).toBe(true);
      expect(closure.some((pkg) => pkg.name === "dev-server")).toBe(false);
    });

    it("marks packages the lockfile limits to some platforms", () => {
      expect(closure.filter((pkg) => pkg.platform).map((pkg) => pkg.name)).toEqual([
        "native-addon-linux-x64",
      ]);
    });
  });

  describe("features", () => {
    const features = (content: string, path = "pkg/index.js") => [
      ...featuresOfFiles([{ path, content }]).keys(),
    ];

    it.each([
      ['const net = require("net");', "net"],
      ["const tls = require('node:tls');", "tls"],
      ['import { createSocket } from "node:dgram";', "dgram"],
      ['import * as http from "http";', "http"],
      ['export { request } from "https";', "https"],
      ['const h2 = await import("node:http2");', "http2"],
      ["const dns = require(`dns`);", "dns"],
      ['import "child_process";', "child_process"],
      ['const { lookup } = require("dns/promises");', "dns"],
      ["process.dlopen(module, file);", "dlopen"],
      ["module.exports = require('./binding.linux-x64.node');", "addon"],
      ["const addon = require('@vendor/addon-darwin-arm64/addon.node');", "addon"],
    ])("finds %s", (line, feature) => {
      expect(features(line)).toEqual([feature]);
    });

    it("finds a .node file the package holds", () => {
      expect(features("", "pkg/build/Release/pty.node")).toEqual(["addon"]);
    });

    it("reads a required x.node next to an x.node.js as that script", () => {
      const files = [
        { path: "pkg/server.js", content: "module.exports = require('./server.node');" },
        { path: "pkg/server.node.js", content: "module.exports = {};" },
      ];
      expect([...featuresOfFiles(files).keys()]).toEqual([]);
    });

    it("ignores module names in prose and other modules", () => {
      expect(
        features(
          [
            "// switches the generated URL from `http` to `https`.",
            'const fs = require("fs"); import path from "node:path";',
            'const name = "http"; const netmask = require("netmask");',
          ].join("\n"),
        ),
      ).toEqual([]);
    });

    it("points at the file and line where a feature shows", () => {
      expect(featuresOfFiles([{ path: "pkg/a.js", content: '\n\nrequire("net");' }])).toEqual(
        new Map([["net", "pkg/a.js:3"]]),
      );
    });
  });

  describe("list", () => {
    const entries = parseDependencyList(
      [
        "# header",
        "[npm]",
        "ws http,net Serves the WebSocket API.",
        "[cargo]",
        "serde JSON messages.",
      ].join("\n"),
    );
    const ws = {
      name: "ws",
      features: new Map([
        ["http", "ws/a.js:1"],
        ["net", "ws/b.js:2"],
      ]),
      missing: [],
    };

    it("passes when every feature is listed", () => {
      expect(checkDependencies([ws], ["serde"], entries)).toEqual([]);
    });

    it("fails on a run-time dependency that is not installed", () => {
      const absent = { name: "beacon", features: new Map(), missing: ["beacon@1.0.0"] };
      expect(checkDependencies([ws, absent], ["serde"], entries)).toEqual([
        {
          location: "pnpm-lock.yaml",
          found:
            'run-time dependency "beacon@1.0.0" is not installed, so its files could not be read',
          action: "install dependencies with `vp i` before running this check",
        },
      ]);
    });

    it("fails on a new run-time dependency that shows a feature", () => {
      const problems = checkDependencies(
        [ws, { name: "beacon", features: new Map([["https", "beacon/index.js:4"]]), missing: [] }],
        ["serde"],
        entries,
      );
      expect(problems).toEqual([
        {
          location: "beacon/index.js:4",
          found: 'run-time dependency "beacon" shows https',
          action: `read what it does with them, then add "beacon https" and a one-line reason to ${dependencyListPath}, or drop the dependency`,
        },
      ]);
    });

    it("fails when a listed package shows more features than its entry names", () => {
      const grown = {
        name: "ws",
        features: new Map([...ws.features, ["child_process", "ws/c.js:9"]]),
        missing: [],
      };
      expect(checkDependencies([grown], ["serde"], entries).map((p) => p.found)).toEqual([
        '"ws" now also shows child_process',
      ]);
    });

    it("fails on a crate of the resource monitor that is not listed", () => {
      expect(checkDependencies([ws], ["serde", "reqwest"], entries).map((p) => p.found)).toEqual([
        'crate "reqwest" of the bundled resource monitor',
      ]);
    });

    it("fails on entries that no longer match, have no reason or name unknown features", () => {
      const stale = parseDependencyList(
        [
          "[npm]",
          "ws http,net,tls Serves the WebSocket API.",
          "left-pad net Removed long ago.",
          "quiet http",
          "odd sockets Unknown feature.",
          "[cargo]",
          "serde JSON messages.",
          "openssl Gone.",
        ].join("\n"),
      );
      expect(
        checkDependencies(
          [ws, { name: "quiet", features: new Map([["http", "q.js:1"]]), missing: [] }],
          ["serde"],
          stale,
        ).map((problem) => `${problem.location} ${problem.found}`),
      ).toEqual([
        `${dependencyListPath}:4 "quiet" has no reason`,
        `${dependencyListPath}:5 "odd" names unknown features sockets`,
        `${dependencyListPath}:2 "ws" no longer shows tls`,
        `${dependencyListPath}:3 "left-pad" is no longer a run-time dependency that shows any feature`,
        `${dependencyListPath}:5 "odd" is no longer a run-time dependency that shows any feature`,
        `${dependencyListPath}:8 crate "openssl" is no longer in native/resource-monitor/Cargo.lock`,
      ]);
    });

    it("reads each crate name once from Cargo.lock", () => {
      expect(
        parseCargoLock(
          'version = 4\n\n[[package]]\nname = "libc"\nversion = "0.2.1"\n\n[[package]]\nname = "libc"\nversion = "0.1.0"\n\n[[package]]\nname = "serde"\nversion = "1.0.0"\n',
        ),
      ).toEqual(["libc", "serde"]);
    });
  });

  it("passes on the repository as it is", () => {
    const { entries, problems } = runDependencyCheck();
    expect(entries.length).toBeGreaterThan(0);
    expect(problems).toEqual([]);
  });
});
