// @effect-diagnostics nodeBuiltinImport:off globalConsole:off - Shared by one-shot CI checks; synchronous Node APIs keep them small.
// The source the host, program and dependency checks read: code that ships or takes part in a
// build. Each rule says why a path is in or out, so a reader can tell a gap from a choice.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

interface ScopeRule {
  readonly pattern: RegExp;
  readonly reason: string;
}

const scopeIncludes: ReadonlyArray<ScopeRule> = [
  {
    pattern: /^(apps|packages)\/[^/]+\/src\//,
    reason: "application and package source, translations included",
  },
  { pattern: /^(apps|packages)\/[^/]+\/scripts\//, reason: "build, development and check scripts" },
  { pattern: /^scripts\//, reason: "repository scripts that developers and CI run" },
  { pattern: /^apps\/web\/index\.html$/, reason: "the page shell, whose inline scripts ship" },
  { pattern: /^native\/resource-monitor\/src\//, reason: "the bundled resource monitor program" },
];

const scopeExcludes: ReadonlyArray<ScopeRule> = [
  { pattern: /\.test\.[cm]?[jt]sx?$/, reason: "unit, integration and browser tests" },
  { pattern: /\.testkit\.[jt]sx?$|\/testkit\//, reason: "test kits that only tests import" },
  {
    pattern: /\/(testing|testUtils|testFixtures|fixtures)\//,
    reason: "test helpers and recorded fixtures",
  },
  { pattern: /\.fixture\.[a-z]+$|\.testFixtures\.ts$/, reason: "test fixtures" },
  { pattern: /^packages\/provider-testing\//, reason: "the provider test harness package" },
  {
    // shell.ts stays in: the metrics and scenario scripts start their programs through it.
    pattern: /^scripts\/scenarios\/(?!shell\.ts$)/,
    reason: "end-to-end scenarios run by their own runner",
  },
  { pattern: /\.ndjson$/, reason: "recorded provider transcripts" },
  {
    pattern: /^scripts\/allowed-(hosts|programs|dependencies)\.txt$/,
    reason: "the reviewed lists themselves, whose reasons may name the hosts they list",
  },
  {
    pattern: /\.(wasm|woff2?|ttf|png|jpe?g|gif|ico|webp|mp3|wav)$/,
    reason: "binary assets hold no source",
  },
];

export interface SourceFile {
  readonly path: string;
  readonly content: string;
}

export interface CheckProblem {
  readonly location: string;
  readonly found: string;
  readonly action: string;
}

export const repoRoot = NodePath.join(
  NodePath.dirname(NodeURL.fileURLToPath(import.meta.url)),
  "../..",
);

export function isInScanScope(path: string): boolean {
  return (
    scopeIncludes.some((rule) => rule.pattern.test(path)) &&
    !scopeExcludes.some((rule) => rule.pattern.test(path))
  );
}

export function readRepoFile(path: string): string {
  return NodeFS.readFileSync(NodePath.join(repoRoot, path), "utf8");
}

export function readScannedSources(): ReadonlyArray<SourceFile> {
  return NodeChildProcess.execFileSync("git", ["ls-files", "-z"], {
    cwd: repoRoot,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  })
    .split("\0")
    .filter((path) => path.length > 0 && isInScanScope(path))
    .map((path) => ({ path, content: readRepoFile(path) }));
}

// Prints one line per problem and sets the exit code, so every check reads the same way.
export function reportProblems(
  name: string,
  problems: ReadonlyArray<CheckProblem>,
  passed: string,
  hint: string,
): void {
  if (problems.length === 0) {
    console.log(`${name}: ${passed}`);
    return;
  }
  console.error(`${name}: ${problems.length} ${problems.length === 1 ? "problem" : "problems"}`);
  for (const problem of problems) {
    console.error(`  ${problem.location} — ${problem.found} — ${problem.action}`);
  }
  console.error(hint);
  process.exitCode = 1;
}

export function isMainModule(moduleUrl: string): boolean {
  return process.argv[1] !== undefined && NodeURL.fileURLToPath(moduleUrl) === process.argv[1];
}
