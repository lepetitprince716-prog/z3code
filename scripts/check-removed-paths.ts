// @effect-diagnostics nodeBuiltinImport:off globalConsole:off - A one-shot CI check; synchronous Node APIs keep it small.
// Fails when a tracked file sits at a path listed in scripts/removed-paths.txt.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

export function parseRemovedPaths(source: string): ReadonlyArray<string> {
  return source
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));
}

// An entry is a repository-relative path as `git ls-files` prints it, with "*" allowed as its last
// character; any other spelling would never match a tracked file and the entry would pass unnoticed.
export function findInvalidEntries(removedPaths: ReadonlyArray<string>): ReadonlyArray<string> {
  return removedPaths.filter(
    (entry) =>
      entry.startsWith("/") ||
      entry.startsWith("./") ||
      entry.includes("..") ||
      /\s/.test(entry) ||
      entry.slice(0, -1).includes("*"),
  );
}

export function findRevivedPaths(
  trackedFiles: ReadonlyArray<string>,
  removedPaths: ReadonlyArray<string>,
): ReadonlyArray<string> {
  const files = new Set(removedPaths);
  const prefixes = removedPaths.flatMap((entry) =>
    entry.endsWith("/") ? [entry] : entry.endsWith("*") ? [entry.slice(0, -1)] : [],
  );
  return trackedFiles.filter(
    (file) => files.has(file) || prefixes.some((prefix) => file.startsWith(prefix)),
  );
}

function main(): void {
  const repoRoot = NodePath.join(NodePath.dirname(NodeURL.fileURLToPath(import.meta.url)), "..");
  const removedPaths = parseRemovedPaths(
    NodeFS.readFileSync(NodePath.join(repoRoot, "scripts/removed-paths.txt"), "utf8"),
  );
  const invalid = findInvalidEntries(removedPaths);
  if (invalid.length > 0) {
    console.error("check-removed-paths: these entries in scripts/removed-paths.txt are not valid:");
    for (const entry of invalid) console.error(`  ${entry}`);
    console.error(
      'Write each entry relative to the repository root, without a leading "/" or "./", "..", or whitespace, and with "*" only as its last character.',
    );
    process.exitCode = 1;
    return;
  }
  const trackedFiles = NodeChildProcess.execFileSync("git", ["ls-files", "-z"], {
    cwd: repoRoot,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  })
    .split("\0")
    .filter((file) => file.length > 0);
  const revived = findRevivedPaths(trackedFiles, removedPaths);
  if (revived.length === 0) {
    console.log(`check-removed-paths: ${removedPaths.length} removed paths, none present`);
    return;
  }
  console.error("check-removed-paths: these files sit at paths z3code removed:");
  for (const file of revived.slice(0, 50)) console.error(`  ${file}`);
  if (revived.length > 50) console.error(`  ... and ${revived.length - 50} more`);
  console.error(
    "Delete them, or drop the entry from scripts/removed-paths.txt if it came back on purpose.",
  );
  process.exitCode = 1;
}

if (process.argv[1] !== undefined && NodeURL.fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}
