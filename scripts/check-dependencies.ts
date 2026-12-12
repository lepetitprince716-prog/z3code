// @effect-diagnostics nodeBuiltinImport:off - A one-shot CI check that walks installed packages; synchronous Node APIs keep it small.
// Fails when a run-time dependency that can open sockets, start programs or load native code is
// not on scripts/allowed-dependencies.txt, or when a crate of the bundled resource monitor is not.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import {
  type CheckProblem,
  isMainModule,
  readRepoFile,
  repoRoot,
  reportProblems,
  type SourceFile,
} from "./lib/egress-scan-scope.ts";

export const dependencyListPath = "scripts/allowed-dependencies.txt";
const cargoLockPath = "native/resource-monitor/Cargo.lock";

// The server and the web UI are what z3code runs; their workspace packages are followed through.
const runtimeImporters = ["apps/server", "apps/web"];

const networkModules = ["net", "tls", "dgram", "http", "https", "http2", "dns", "child_process"];

// `platform`: the lockfile limits the package to some operating systems or CPUs, which is how
// prebuilt native code ships; such a package is not installed on every machine, so its files are
// not read. `addon`: it holds or requires a `.node` file. `dlopen`: it calls `process.dlopen`.
const featureNames: ReadonlyArray<string> = [...networkModules, "addon", "dlopen", "platform"];

export interface Lockfile {
  readonly importers: ReadonlyMap<string, ReadonlyMap<string, string>>;
  readonly platformPackages: ReadonlySet<string>;
  readonly optionalPeers: ReadonlyMap<string, ReadonlySet<string>>;
  readonly snapshots: ReadonlyMap<string, ReadonlyMap<string, string>>;
}

export interface ClosurePackage {
  readonly name: string;
  readonly key: string;
  readonly platform: boolean;
}

const unquote = (text: string) => text.replace(/^'(.*)'$/, "$1");

// Reads the importers, packages and snapshots of pnpm's lockfile, which is all the closure needs.
// Only production and optional dependencies are kept; development ones never run in z3code.
export function parsePnpmLock(source: string): Lockfile {
  const documents = source.split(/^---$/m);
  const lock = documents[documents.length - 1]!;
  const importers = new Map<string, Map<string, string>>();
  const platformPackages = new Set<string>();
  const optionalPeers = new Map<string, Set<string>>();
  const snapshots = new Map<string, Map<string, string>>();
  let section = "";
  let entry = "";
  let group = "";
  let dependency = "";
  for (const line of lock.split("\n")) {
    if (/^\S/.test(line)) {
      section = line.replace(/:.*$/, "");
      continue;
    }
    const indent = line.length - line.trimStart().length;
    const text = line.trim();
    if (text.length === 0) continue;
    if (indent === 2) {
      entry = unquote(text.replace(/:$/, "").replace(/:\s.*$/, ""));
      group = "";
      continue;
    }
    if (section === "importers") {
      if (indent === 4) group = text.replace(/:$/, "");
      else if (indent === 6) dependency = unquote(text.replace(/:$/, ""));
      else if (
        indent === 8 &&
        text.startsWith("version: ") &&
        (group === "dependencies" || group === "optionalDependencies")
      ) {
        const deps = importers.get(entry) ?? new Map<string, string>();
        deps.set(dependency, text.slice("version: ".length));
        importers.set(entry, deps);
      }
    } else if (section === "packages") {
      if (indent === 4) {
        group = text.replace(/:.*$/, "");
        if (group === "os" || group === "cpu" || group === "libc") platformPackages.add(entry);
      } else if (indent === 6 && group === "peerDependenciesMeta") {
        dependency = unquote(text.replace(/:$/, ""));
      } else if (indent === 8 && group === "peerDependenciesMeta" && text === "optional: true") {
        optionalPeers.set(entry, (optionalPeers.get(entry) ?? new Set()).add(dependency));
      }
    } else if (section === "snapshots") {
      if (indent === 4) group = text.replace(/:.*$/, "");
      else if (indent === 6 && (group === "dependencies" || group === "optionalDependencies")) {
        const separator = text.indexOf(": ");
        const deps = snapshots.get(entry) ?? new Map<string, string>();
        deps.set(unquote(text.slice(0, separator)), unquote(text.slice(separator + 2)));
        snapshots.set(entry, deps);
      }
    }
  }
  return { importers, optionalPeers, platformPackages, snapshots };
}

// A dependency version is `1.2.3(peer@4)`, an alias `real-name@1.2.3`, or `link:../path`.
function snapshotKey(name: string, version: string): string {
  const base = version.replace(/\(.*$/, "");
  return base.includes("@") ? version : `${name}@${version}`;
}

function packageKey(snapshot: string): string {
  return snapshot.replace(/\(.*$/, "");
}

function packageName(key: string): string {
  return key.slice(0, key.lastIndexOf("@"));
}

export interface ClosureVisit {
  readonly key: string;
  readonly name: string;
  readonly parent: string | undefined;
}

// Walks the run-time dependency closure of the importers. `visit` sees each snapshot once, with
// the snapshot or importer that pulled it in, so a caller can follow the installed tree alongside.
export function walkRuntimeClosure(
  lock: Lockfile,
  roots: ReadonlyArray<string>,
  visit: (step: ClosureVisit) => void = () => {},
): ReadonlyArray<ClosurePackage> {
  const seenImporters = new Set<string>();
  const seenSnapshots = new Set<string>();
  const queue: Array<ClosureVisit> = [];
  const enqueueImporter = (path: string) => {
    if (seenImporters.has(path)) return;
    seenImporters.add(path);
    for (const [name, version] of lock.importers.get(path) ?? []) {
      if (version.startsWith("link:")) {
        enqueueImporter(NodePath.posix.normalize(NodePath.posix.join(path, version.slice(5))));
      } else {
        queue.push({ key: snapshotKey(name, version), name, parent: `importer:${path}` });
      }
    }
  };
  for (const root of roots) enqueueImporter(root);
  const packages = new Map<string, ClosurePackage>();
  while (queue.length > 0) {
    const step = queue.shift()!;
    if (seenSnapshots.has(step.key)) continue;
    seenSnapshots.add(step.key);
    visit(step);
    const key = packageKey(step.key);
    packages.set(key, {
      name: packageName(key),
      key,
      platform: lock.platformPackages.has(key),
    });
    // An optional peer is used only when whoever installs the package provides it. A production
    // install has it only when something in the closure depends on it, not because a development
    // tool in the workspace satisfied it; required peers are installed with the package.
    const optionalPeers = lock.optionalPeers.get(key);
    for (const [name, version] of lock.snapshots.get(step.key) ?? []) {
      if (optionalPeers?.has(name)) continue;
      queue.push({ key: snapshotKey(name, version), name, parent: step.key });
    }
  }
  return [...packages.values()];
}

const moduleName = String.raw`(?:node:)?(${networkModules.join("|")})(?:/[\w/]*)?`;
// A call may take a template literal; a static import or export only a quoted string.
const networkImportPattern = new RegExp(
  String.raw`(?:(?:require|import)\s*\(\s*(["'\x60])${moduleName}\1|\b(?:from|import)\s*(["'])${moduleName}\3)`,
  "g",
);
const addonRequirePattern = /require\s*\(\s*(["'`])([^"'`\n]*\.node)\1\s*\)/g;

// The features one package's files show, each with the first place it shows: the network and
// process modules it imports, a `.node` file it holds or requires, and a call to `process.dlopen`.
// A required `./x.node` that sits next to an `x.node.js` is that script, not an addon.
export function featuresOfFiles(files: ReadonlyArray<SourceFile>): ReadonlyMap<string, string> {
  const paths = new Set(files.map((file) => NodePath.normalize(file.path)));
  const features = new Map<string, string>();
  for (const file of files) {
    const add = (feature: string, index: number) => {
      if (features.has(feature)) return;
      const line = file.content.slice(0, index).split("\n").length;
      features.set(feature, `${file.path}:${line}`);
    };
    if (file.path.endsWith(".node")) {
      add("addon", 0);
      continue;
    }
    for (const match of file.content.matchAll(networkImportPattern)) {
      add((match[2] ?? match[4])!, match.index);
    }
    for (const match of file.content.matchAll(addonRequirePattern)) {
      const specifier = match[2]!;
      const script = specifier.startsWith(".")
        ? `${NodePath.join(NodePath.dirname(file.path), specifier)}.js`
        : undefined;
      if (script === undefined || !paths.has(script)) add("addon", match.index);
    }
    const dlopen = file.content.indexOf("process.dlopen");
    if (dlopen >= 0) add("dlopen", dlopen);
  }
  return features;
}

export function parseCargoLock(source: string): ReadonlyArray<string> {
  return [
    ...new Set([...source.matchAll(/^\[\[package\]\]\nname = "([^"]+)"/gm)].map((m) => m[1]!)),
  ];
}

export interface DependencyEntry {
  readonly kind: "npm" | "cargo";
  readonly name: string;
  readonly features: ReadonlySet<string>;
  readonly reason: string;
  readonly line: number;
}

export function parseDependencyList(source: string): ReadonlyArray<DependencyEntry> {
  let kind: "npm" | "cargo" | undefined;
  return source.split("\n").flatMap((raw, index): ReadonlyArray<DependencyEntry> => {
    const text = raw.trim();
    if (text.length === 0 || text.startsWith("#")) return [];
    if (text === "[npm]" || text === "[cargo]") {
      kind = text === "[npm]" ? "npm" : "cargo";
      return [];
    }
    const words = text.split(/\s+/);
    if (kind === "cargo") {
      return [
        {
          kind,
          name: words[0]!,
          features: new Set(),
          reason: words.slice(1).join(" "),
          line: index + 1,
        },
      ];
    }
    return [
      {
        kind: kind ?? "npm",
        name: words[0]!,
        features: new Set((words[1] ?? "").split(",").filter((word) => word.length > 0)),
        reason: words.slice(2).join(" "),
        line: index + 1,
      },
    ];
  });
}

function nodeModulesDirOf(packageDir: string): string {
  const marker = `${NodePath.sep}node_modules${NodePath.sep}`;
  return packageDir.slice(0, packageDir.lastIndexOf(marker) + marker.length - 1);
}

function readPackageFiles(packageDir: string): ReadonlyArray<SourceFile> {
  const files: Array<SourceFile> = [];
  const walk = (dir: string) => {
    for (const item of NodeFS.readdirSync(dir, { withFileTypes: true })) {
      const path = NodePath.join(dir, item.name);
      if (item.isDirectory()) {
        if (item.name !== "node_modules") walk(path);
      } else if (item.name.endsWith(".node")) {
        files.push({ path, content: "" });
      } else if (/\.[cm]?js$/.test(item.name)) {
        files.push({ path, content: NodeFS.readFileSync(path, "utf8") });
      }
    }
  };
  walk(packageDir);
  return files;
}

export interface RuntimePackage {
  readonly name: string;
  // Each feature with where it shows: a file and line in the installed package, or the lockfile.
  readonly features: ReadonlyMap<string, string>;
  // Lockfile keys of versions that are not installed, whose files therefore could not be read.
  readonly missing: ReadonlyArray<string>;
}

// Each run-time package by name with the union of its versions' features. A platform package is
// judged from the lockfile alone, because each machine installs only the ones for itself.
export function collectRuntimePackages(lock: Lockfile): ReadonlyArray<RuntimePackage> {
  const installedDirs = new Map<string, string>();
  const closure = walkRuntimeClosure(lock, runtimeImporters, (step) => {
    const base =
      step.parent === undefined
        ? undefined
        : step.parent.startsWith("importer:")
          ? NodePath.join(repoRoot, step.parent.slice("importer:".length), "node_modules")
          : installedDirs.has(step.parent)
            ? nodeModulesDirOf(installedDirs.get(step.parent)!)
            : undefined;
    if (base === undefined) return;
    const candidate = NodePath.join(base, step.name);
    if (NodeFS.existsSync(candidate)) installedDirs.set(step.key, NodeFS.realpathSync(candidate));
  });
  const dirsByPackage = new Map<string, Set<string>>();
  for (const [snapshot, dir] of installedDirs) {
    const key = packageKey(snapshot);
    dirsByPackage.set(key, (dirsByPackage.get(key) ?? new Set()).add(dir));
  }
  const byName = new Map<string, { features: Map<string, string>; missing: Array<string> }>();
  for (const pkg of closure) {
    const found = byName.get(pkg.name) ?? { features: new Map<string, string>(), missing: [] };
    byName.set(pkg.name, found);
    if (pkg.platform) {
      found.features.set("platform", `pnpm-lock.yaml (${pkg.key})`);
      continue;
    }
    const dirs = dirsByPackage.get(pkg.key);
    if (dirs === undefined) found.missing.push(pkg.key);
    for (const dir of dirs ?? []) {
      for (const [feature, where] of featuresOfFiles(readPackageFiles(dir))) {
        if (!found.features.has(feature)) {
          found.features.set(feature, NodePath.relative(repoRoot, where));
        }
      }
    }
  }
  return [...byName].map(([name, found]) => ({ name, ...found }));
}

export function checkDependencies(
  packages: ReadonlyArray<RuntimePackage>,
  crates: ReadonlyArray<string>,
  entries: ReadonlyArray<DependencyEntry>,
): ReadonlyArray<CheckProblem> {
  const problems: Array<CheckProblem> = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    const location = `${dependencyListPath}:${entry.line}`;
    const id = `${entry.kind}:${entry.name}`;
    if (seen.has(id)) {
      problems.push({
        location,
        found: `"${entry.name}" is listed twice`,
        action: "keep one entry",
      });
    }
    seen.add(id);
    const unknown = [...entry.features].filter((feature) => !featureNames.includes(feature));
    if (unknown.length > 0 || (entry.kind === "npm" && entry.features.size === 0)) {
      problems.push({
        location,
        found: `"${entry.name}" names ${unknown.length > 0 ? `unknown features ${unknown.join(", ")}` : "no features"}`,
        action: `write its features as a comma-separated list of ${featureNames.join(", ")}`,
      });
    }
    if (entry.reason.length === 0) {
      problems.push({
        location,
        found: `"${entry.name}" has no reason`,
        action: "write one line saying how z3code uses it and whether it connects on its own",
      });
    }
  }
  const npmEntries = new Map(
    entries.filter((entry) => entry.kind === "npm").map((entry) => [entry.name, entry]),
  );
  const flagged = new Set<string>();
  for (const pkg of packages) {
    for (const key of pkg.missing) {
      problems.push({
        location: "pnpm-lock.yaml",
        found: `run-time dependency "${key}" is not installed, so its files could not be read`,
        action: "install dependencies with `vp i` before running this check",
      });
    }
    if (pkg.features.size === 0) continue;
    flagged.add(pkg.name);
    const entry = npmEntries.get(pkg.name);
    const shown = [...pkg.features.keys()].sort();
    if (entry === undefined) {
      problems.push({
        location: pkg.features.get(shown[0]!)!,
        found: `run-time dependency "${pkg.name}" shows ${shown.join(", ")}`,
        action: `read what it does with them, then add "${pkg.name} ${shown.join(",")}" and a one-line reason to ${dependencyListPath}, or drop the dependency`,
      });
      continue;
    }
    for (const feature of shown) {
      if (entry.features.has(feature)) continue;
      problems.push({
        location: pkg.features.get(feature)!,
        found: `"${pkg.name}" now also shows ${feature}`,
        action: `read what it does with it, then add ${feature} to its entry at ${dependencyListPath}:${entry.line} and update the reason`,
      });
    }
    for (const feature of entry.features) {
      if (pkg.features.has(feature)) continue;
      problems.push({
        location: `${dependencyListPath}:${entry.line}`,
        found: `"${pkg.name}" no longer shows ${feature}`,
        action: "remove the feature from the entry",
      });
    }
  }
  for (const entry of npmEntries.values()) {
    if (flagged.has(entry.name)) continue;
    problems.push({
      location: `${dependencyListPath}:${entry.line}`,
      found: `"${entry.name}" is no longer a run-time dependency that shows any feature`,
      action: "delete the entry",
    });
  }
  const crateEntries = new Map(
    entries.filter((entry) => entry.kind === "cargo").map((entry) => [entry.name, entry]),
  );
  for (const crate of crates) {
    if (crateEntries.has(crate)) continue;
    problems.push({
      location: cargoLockPath,
      found: `crate "${crate}" of the bundled resource monitor`,
      action: `read what it does, then add "${crate}" and a one-line reason under [cargo] in ${dependencyListPath}`,
    });
  }
  for (const entry of crateEntries.values()) {
    if (crates.includes(entry.name)) continue;
    problems.push({
      location: `${dependencyListPath}:${entry.line}`,
      found: `crate "${entry.name}" is no longer in ${cargoLockPath}`,
      action: "delete the entry",
    });
  }
  return problems;
}

export function runDependencyCheck(): {
  readonly entries: ReadonlyArray<DependencyEntry>;
  readonly problems: ReadonlyArray<CheckProblem>;
} {
  const entries = parseDependencyList(readRepoFile(dependencyListPath));
  const packages = collectRuntimePackages(parsePnpmLock(readRepoFile("pnpm-lock.yaml")));
  const crates = parseCargoLock(readRepoFile(cargoLockPath));
  return { entries, problems: checkDependencies(packages, crates, entries) };
}

if (isMainModule(import.meta.url)) {
  const { entries, problems } = runDependencyCheck();
  reportProblems(
    "check-dependencies",
    problems,
    `${entries.length} listed dependencies, every run-time dependency with a listed feature is listed`,
    `Run it after installing dependencies; see the header of ${dependencyListPath} for what each feature means.`,
  );
}
