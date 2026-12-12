// Fails when z3code's own source names a host that scripts/allowed-hosts.txt does not list. It
// needs no installed dependencies, so CI can run it before the install step.
import {
  type CheckProblem,
  isMainModule,
  readRepoFile,
  readScannedSources,
  reportProblems,
  type SourceFile,
} from "./lib/egress-scan-scope.ts";

export const hostListPath = "scripts/allowed-hosts.txt";

// A host without a scheme is recognised only when its last label is one of these. The full list of
// top-level domains holds ordinary words, and dotted lower-case words are also the shape of
// translation keys and property paths, so this table is what keeps the check readable.
const bareHostSuffixes: ReadonlySet<string> = new Set([
  "ai",
  "app",
  "cloud",
  "co",
  "codes",
  "com",
  "dev",
  "gg",
  "io",
  "me",
  "net",
  "org",
  "sh",
  "so",
  "xyz",
]);

type HostFindingKind = "url" | "protocol-relative" | "bare" | "ipv4" | "ipv6";

export interface HostFinding {
  readonly path: string;
  readonly line: number;
  readonly host: string;
  readonly kind: HostFindingKind;
}

export interface HostEntry {
  readonly host: string;
  readonly reason: string;
  readonly line: number;
}

const hostToken = String.raw`[^\s/?#"'\x60<>\\()[\]{},;|*^]+|\[[0-9A-Fa-f:.%]+\]`;
const schemeUrlPattern = new RegExp(
  String.raw`(?:\b([a-zA-Z][a-zA-Z0-9+.-]*)|\})://(${hostToken})`,
  "g",
);
const quotedProtocolRelativePattern = new RegExp(String.raw`["'\x60]//(${hostToken})`, "g");
const markupProtocolRelativePattern = new RegExp(String.raw`(?<![\w:/])//(${hostToken})`, "g");
const bareHostPattern =
  /(["'`])((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+([a-z]{2,}))(?::\d{1,5})?(?:\/[^"'`\s]*)?\1/gi;
const ipv4Pattern = /(?<![\w.])(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?![\w]|\.\d)/g;
const ipv6Pattern = /\[([0-9A-Fa-f]{0,4}(?::[0-9A-Fa-f]{0,4}){2,7})\]/g;
const webSchemes = new Set(["http", "https", "ws", "wss"]);
const hostShape = /^(?:[a-z0-9_](?:[a-z0-9_-]*[a-z0-9_])?\.)*[a-z0-9_](?:[a-z0-9_-]*[a-z0-9_])?$/;

// Hosts that never leave the machine or never resolve, so the list does not name them.
function isReservedHost(host: string): boolean {
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return host.startsWith("127.") || host === "0.0.0.0";
  if (host.includes(":")) return host === "::1" || host === "::";
  return (
    host === "localhost" ||
    /\.(localhost|test|example|invalid)$/.test(host) ||
    /(^|\.)example\.(com|net|org)$/.test(host)
  );
}

// Returns the host a URL authority names, or undefined when the authority is built at run time.
function hostFromAuthority(authority: string): string | undefined {
  const withoutUser = authority.slice(authority.lastIndexOf("@") + 1);
  if (withoutUser.startsWith("[")) {
    const end = withoutUser.indexOf("]");
    return end > 1 ? withoutUser.slice(1, end).toLowerCase() : undefined;
  }
  const host = withoutUser.replace(/:\d*$/, "").replace(/\.$/, "").toLowerCase();
  return hostShape.test(host) ? host : undefined;
}

export function findHosts(path: string, content: string): ReadonlyArray<HostFinding> {
  const markup = /\.(html|css)$/.test(path);
  const findings: Array<HostFinding> = [];
  content.split("\n").forEach((text, index) => {
    const seen = new Set<string>();
    const add = (host: string | undefined, kind: HostFindingKind) => {
      if (host === undefined || isReservedHost(host) || seen.has(host)) return;
      seen.add(host);
      findings.push({ path, line: index + 1, host, kind });
    };
    for (const match of text.matchAll(schemeUrlPattern)) {
      const scheme = match[1]?.toLowerCase();
      const host = hostFromAuthority(match[2]!);
      if (host === undefined) continue;
      // A literal non-web scheme such as an editor's often names a target, not a host, after
      // "://"; a name with a dot is a host whatever the scheme. A scheme built in a template
      // could be a web one, so it counts as one.
      if (scheme !== undefined && !webSchemes.has(scheme) && !host.includes(".")) continue;
      add(host, "url");
    }
    for (const pattern of markup
      ? [quotedProtocolRelativePattern, markupProtocolRelativePattern]
      : [quotedProtocolRelativePattern]) {
      for (const match of text.matchAll(pattern)) {
        const host = hostFromAuthority(match[1]!);
        if (host?.includes(".")) add(host, "protocol-relative");
      }
    }
    for (const match of text.matchAll(bareHostPattern)) {
      if (bareHostSuffixes.has(match[3]!.toLowerCase())) add(match[2]!.toLowerCase(), "bare");
    }
    // SVG allows the next decimal coordinate to begin without a separator.
    const outsidePaths = text.replace(/\sd=(["'])[Mm][MmZzLlHhVvCcSsQqTtAaEe\d+.,\s-]+\1/g, " ");
    for (const match of outsidePaths.matchAll(ipv4Pattern)) {
      const octets = match.slice(1, 5).map(Number);
      if (octets.every((octet) => octet <= 255)) add(octets.join("."), "ipv4");
    }
    for (const match of text.matchAll(ipv6Pattern)) {
      add(match[1]!.toLowerCase(), "ipv6");
    }
  });
  return findings;
}

export function parseHostList(source: string): ReadonlyArray<HostEntry> {
  return source.split("\n").flatMap((raw, index) => {
    const text = raw.trim();
    if (text.length === 0 || text.startsWith("#")) return [];
    const [host = "", ...rest] = text.split(/\s+/);
    return [{ host, reason: rest.join(" "), line: index + 1 }];
  });
}

function entryCovers(entry: string, host: string): boolean {
  return entry.startsWith("*.") ? host.endsWith(entry.slice(1)) : entry === host;
}

function describeEntryShapeProblem(entry: string): string | undefined {
  const name = entry.startsWith("*.") ? entry.slice(2) : entry;
  if (name !== name.toLowerCase()) return "is not lower case";
  if (entry.startsWith("*.") && !name.includes("."))
    return "covers a whole top-level domain; list each host instead";
  if (!hostShape.test(name) && !/^[0-9a-f:]+$/.test(name)) return "is not a host name or address";
  if (isReservedHost(name)) return "is a reserved or loopback name the check never reports";
  return undefined;
}

export function checkHosts(
  files: ReadonlyArray<SourceFile>,
  entries: ReadonlyArray<HostEntry>,
): ReadonlyArray<CheckProblem> {
  const problems: Array<CheckProblem> = [];
  const listed = new Set<string>();
  for (const entry of entries) {
    const location = `${hostListPath}:${entry.line}`;
    const shape = describeEntryShapeProblem(entry.host);
    if (shape !== undefined) {
      problems.push({
        location,
        found: `entry "${entry.host}" ${shape}`,
        action: "fix or delete the entry",
      });
    }
    if (listed.has(entry.host)) {
      problems.push({
        location,
        found: `"${entry.host}" is listed twice`,
        action: "keep one entry",
      });
    }
    listed.add(entry.host);
    if (entry.reason.length === 0) {
      problems.push({
        location,
        found: `"${entry.host}" has no reason`,
        action:
          "write one line after the host saying what uses it and whether z3code connects to it",
      });
    }
  }
  const used = new Set<string>();
  for (const file of files) {
    for (const finding of findHosts(file.path, file.content)) {
      const entry = entries.find((candidate) => entryCovers(candidate.host, finding.host));
      if (entry !== undefined) {
        used.add(entry.host);
        continue;
      }
      problems.push({
        location: `${finding.path}:${finding.line}`,
        found: `${finding.kind === "url" || finding.kind === "protocol-relative" ? "URL host" : `${finding.kind} host literal`} "${finding.host}"`,
        action: `remove it, or add "${finding.host}" to ${hostListPath} with a one-line reason`,
      });
    }
  }
  for (const entry of entries) {
    if (used.has(entry.host)) continue;
    problems.push({
      location: `${hostListPath}:${entry.line}`,
      found: `"${entry.host}" no longer appears in the source`,
      action: "delete the entry",
    });
  }
  return problems;
}

export function runHostCheck(): {
  readonly entries: ReadonlyArray<HostEntry>;
  readonly problems: ReadonlyArray<CheckProblem>;
} {
  const entries = parseHostList(readRepoFile(hostListPath));
  return { entries, problems: checkHosts(readScannedSources(), entries) };
}

if (isMainModule(import.meta.url)) {
  const { entries, problems } = runHostCheck();
  reportProblems(
    "check-hosts",
    problems,
    `${entries.length} listed hosts, every host in the source is listed`,
    `Every host z3code's source names needs a reviewed reason; see the header of ${hostListPath}.`,
  );
}
