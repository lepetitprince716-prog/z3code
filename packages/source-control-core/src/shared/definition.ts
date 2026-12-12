import { SourceControlProviderKind, type SourceControlProviderInfo } from "@t3tools/contracts";
import {
  canonicalRepositoryPath,
  normalizeGitRemoteUrl,
  parseGitRemoteRepository,
} from "@t3tools/shared/git";
import { userlessScpRemoteHost } from "@t3tools/shared/sourceControl";

/**
 * The host and repository are lower case, like a project's repository key. `authority` keeps the port for hosts whose identity includes it.
 */
export interface ChangeRequestLink {
  readonly host: string;
  readonly repository: string;
  readonly number: number;
  readonly authority?: string;
}

/**
 * An issue as a URL names it: the host it is served from, the container the tracker addresses
 * it by, and its native key there. Written like a project's own binding, lower case, because
 * links are matched against those.
 */
export interface IssueLink {
  readonly host: string;
  readonly scope: string;
  /** An equivalent binding scope when the provider allows another spelling in URLs. */
  readonly scopeAlias?: string;
  readonly key: string;
}

export interface ParsedChangeRequestUrl extends ChangeRequestLink {
  /** The repository's browser URL, without query or hash. */
  readonly repositoryUrl: string;
}

export interface CommitLink {
  readonly host: string;
  readonly repository: string;
  readonly sha: string;
  readonly authority?: string;
}

export interface ChangeRequestUrlInput {
  readonly host: string;
  readonly repository: string;
  readonly number: number;
  readonly remoteUrl?: string | undefined;
  /** The repository's browser URL; when given, the result is this plus the host's route. */
  readonly webUrl?: string | undefined;
}

/** A git remote's host, as `recognizeRemote` reads it. */
export interface GitRemoteHost {
  /** Trimmed. */
  readonly remoteUrl: string;
  /** Lower case. Keeps the port of an HTTP remote, never an SSH one. */
  readonly host: string;
  /** `host` without its port. */
  readonly hostname: string;
}

/**
 * A host's mark as data, so web and mobile draw the same artwork without React in the host's
 * package. Paths only: a circle or rectangle is written as a path.
 */
export interface SourceControlIcon {
  readonly viewBox: string;
  /** Always in user space, as `gradientUnits="userSpaceOnUse"`. */
  readonly gradients?: ReadonlyArray<SourceControlIconGradient>;
  readonly paths: ReadonlyArray<SourceControlIconPath>;
}

interface SourceControlIconGradient {
  /** Unique within the icon; renderers make it unique on the page. */
  readonly id: string;
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly transform?: string;
  readonly stops: ReadonlyArray<{
    readonly offset: number;
    readonly color: string;
    readonly opacity?: number;
  }>;
}

/** A colour, `currentColor` for a mark drawn in the text colour, or one of the icon's gradients. */
type SourceControlIconPaint = string | { readonly gradient: string };

interface SourceControlIconPath {
  readonly d: string;
  /** Absent means unfilled. */
  readonly fill?: SourceControlIconPaint;
  readonly fillRule?: "evenodd" | "nonzero";
  readonly fillOpacity?: number;
  readonly stroke?: string;
  readonly strokeWidth?: number;
}

/**
 * What the server and every client know about a forge. It is plain data and pure functions so
 * one copy serves both sides; a lint rule keeps UI runtimes out of `shared/`.
 */
export interface SourceControlDefinition {
  readonly kind: SourceControlProviderKind;
  readonly label: string;
  /** Null for a host without a mark of its own; clients draw a generic change request glyph. */
  readonly icon: SourceControlIcon | null;
  readonly publicHost: string | null;
  readonly defaultCloneTransport: "https" | "ssh";
  readonly changeRequestUrl: (input: ChangeRequestUrlInput) => string | null;
  /** `known` is set when the caller already knows this host serves the URL's repository. */
  readonly parseCommitUrl?: (url: URL, known: boolean) => CommitLink | null;
  /** Null when the URL is not one of this host's change requests. */
  readonly parseChangeRequestUrl: (url: URL) => ParsedChangeRequestUrl | null;
  /**
   * Null when the URL is not one of this host's issues. Absent for a host with none. `known` is
   * set when the caller already knows this host serves the URL's repository.
   */
  readonly parseIssueUrl?: (url: URL, known: boolean) => IssueLink | null;
  /**
   * The repository URL when `url` is a page inside one of this host's repositories. `known` is set
   * when the caller already knows this host serves the URL's repository. Off a known host, return
   * `url.href` when the path may already be a clone URL, so no rewrite happens.
   */
  readonly repositoryUrlFromPage?: (url: URL, known: boolean) => string | null;
  /** Null when this host does not claim the remote. Asked in the registry's recognition order. */
  readonly recognizeRemote: (remote: GitRemoteHost) => SourceControlProviderInfo | null;
  /**
   * The key of a remote's lower case `host/path`, `.git` suffix kept, for a host that spells it
   * apart from `normalizeGitRemoteUrl`: over SSH and the web, or with `.git` as part of the name.
   * Null when the key is not this host's. Persisted keys are built with it: output must not change.
   */
  readonly repositoryKeyFromRemote?: (key: string) => string | null;
  /**
   * For a host with more than one spelling of a repository key: the one every spelling compares
   * equal under. Null when the key is not this host's.
   */
  readonly canonicalRepositoryKey?: (key: string) => string | null;
}

const FULL_COMMIT_SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/iu;

export function parseCommitPath(url: URL, route: RegExp): CommitLink | null {
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const match = route.exec(url.pathname);
  const repository = match?.[1];
  const sha = match?.[2];
  return repository && sha && FULL_COMMIT_SHA.test(sha)
    ? {
        host: url.hostname.toLowerCase(),
        repository: canonicalRepositoryPath(repository),
        sha: sha.toLowerCase(),
        ...(url.port ? { authority: url.host.toLowerCase() } : {}),
      }
    : null;
}

/**
 * Reads a change request from `url` with `route`, whose first group is the repository path and
 * second the number.
 */
export function parseChangeRequestPath(url: URL, route: RegExp): ParsedChangeRequestUrl | null {
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const match = route.exec(url.pathname);
  const repository = match?.[1];
  const number = Number(match?.[2]);
  return repository && Number.isSafeInteger(number) && number > 0
    ? {
        host: url.hostname.toLowerCase(),
        repository: canonicalRepositoryPath(repository),
        number,
        repositoryUrl: `${url.origin}/${repository}`,
      }
    : null;
}

/** Reads an issue from `url` with `route`, whose groups are the scope and the issue number. */
export function parseIssuePath(url: URL, route: RegExp): IssueLink | null {
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const match = route.exec(url.pathname);
  const scope = match?.[1];
  const number = Number(match?.[2]);
  return scope && Number.isSafeInteger(number) && number > 0
    ? { host: url.hostname.toLowerCase(), scope: scope.toLowerCase(), key: String(number) }
    : null;
}

/** Reads a repository page from `url` with `route`, whose first group is the repository path. */
export function repositoryUrlFromPagePath(url: URL, route: RegExp): string | null {
  const repository = route.exec(url.pathname)?.[1];
  if (!repository) return null;
  // Keeps the credentials and port a private clone relies on.
  const repositoryUrl = new URL(url);
  repositoryUrl.pathname = `/${repository}`;
  repositoryUrl.search = "";
  repositoryUrl.hash = "";
  return repositoryUrl.href;
}

export function changeRequestUrlBelow(webUrl: string, route: string): string {
  return `${webUrl.replace(/\/+$/u, "")}/${route}`;
}

/** An HTTP remote on `host` names the server's web origin, port included; SSH remotes do not. */
export function remoteWebOrigin(host: string, remoteUrl: string | undefined): string {
  try {
    const remote = new URL(remoteUrl ?? "");
    if (
      (remote.protocol === "http:" || remote.protocol === "https:") &&
      (remote.hostname.toLowerCase() === host.toLowerCase() ||
        remote.host.toLowerCase() === host.toLowerCase())
    ) {
      return remote.origin;
    }
  } catch {
    // SSH remotes do not specify the server's web origin.
  }
  return `https://${host}`;
}

export function defineSourceControl<const Definition extends SourceControlDefinition>(
  definition: Definition,
): Definition {
  return definition;
}

function hasBracketedHost(text: string): boolean {
  const atBracket = text.indexOf("@[");
  const hostStart = atBracket >= 0 ? atBracket + 1 : 0;
  return text.startsWith("[", hostStart) && text.includes("]", hostStart + 1);
}

// Follows Git's connect.c split (brackets on remote and host part) and ssh's last-"@" split.
function scpRemoteHost(remote: string): string | null {
  const colon = remote.indexOf(":");
  if (colon < 0 || remote.includes("://")) return null;
  const slash = remote.indexOf("/");
  if (slash >= 0 && slash < colon) return null;
  const userHost = remote.slice(0, colon);
  if (hasBracketedHost(remote) || hasBracketedHost(userHost)) return null;
  if (userHost.startsWith("-") || remote.startsWith("-", colon + 1)) return null;
  const at = userHost.lastIndexOf("@");
  const host = at > 0 ? userHost.slice(at + 1) : "";
  return host.trim().length > 0 ? host : null;
}

/** Null when the remote names no host, such as a local path. */
export function parseGitRemoteHost(remoteUrl: string): GitRemoteHost | null {
  const trimmed = remoteUrl.trim();
  if (trimmed.length === 0) return null;
  let host: string;
  const scpHost = scpRemoteHost(trimmed) ?? userlessScpRemoteHost(trimmed);
  if (scpHost) {
    host = scpHost.toLowerCase();
  } else {
    try {
      const url = new URL(trimmed);
      host = (url.protocol === "ssh:" ? url.hostname : url.host).toLowerCase();
    } catch {
      return null;
    }
  }
  if (host.length === 0) return null;
  let hostname: string;
  try {
    hostname = new URL(`https://${host}`).hostname.toLowerCase();
  } catch {
    hostname = host.replace(/:\d+$/u, "").toLowerCase();
  }
  return { remoteUrl: trimmed, host, hostname };
}

/** What a remote on a host no definition claims reads as. */
function unknownRemoteProvider(remote: GitRemoteHost): SourceControlProviderInfo {
  return {
    kind: SourceControlProviderKind.make("unknown"),
    name: remote.host,
    baseUrl: `https://${remote.host}`,
  };
}

const UNKNOWN_SOURCE_CONTROL_CLIENT: SourceControlDefinition = {
  kind: SourceControlProviderKind.make("unknown"),
  label: "source control",
  icon: null,
  publicHost: null,
  defaultCloneTransport: "ssh",
  changeRequestUrl: () => null,
  parseChangeRequestUrl: () => null,
  recognizeRemote: () => null,
};

export interface ParsedChangeRequest {
  readonly definition: SourceControlDefinition;
  readonly link: ParsedChangeRequestUrl;
}

export interface ParsedCommit {
  readonly definition: SourceControlDefinition;
  readonly link: CommitLink;
}

export interface SourceControlDefinitionRegistry {
  readonly get: (kind: string | null | undefined) => SourceControlDefinition;
  readonly find: (kind: string) => SourceControlDefinition | undefined;
  readonly findByPublicHost: (hostname: string) => SourceControlDefinition | undefined;
  /**
   * The host whose `publicHost` is `hostname` or a parent domain of it, such as GitHub for
   * `gist.github.com`: which host a link is on, not one z3code can read from.
   */
  readonly findByPublicDomain: (hostname: string) => SourceControlDefinition | undefined;
  /** The first host, in registry order, that reads `url` as one of its change requests. */
  readonly parseChangeRequestUrl: (url: string) => ParsedChangeRequest | null;
  /** The first host, in registry order, that reads `url` as one of its issues, or `kind` alone. */
  readonly parseIssueUrl: (
    url: string,
    kind?: SourceControlProviderKind,
  ) => { readonly definition: SourceControlDefinition; readonly link: IssueLink } | null;
  readonly parseCommitUrl: (url: string, kind?: SourceControlProviderKind) => ParsedCommit | null;
  /** The repository a page URL copied from a browser is in, such as a branch or file view. */
  readonly repositoryUrlFromPage: (url: string) => string | null;
  /**
   * The host a remote is on, from the first definition in recognition order that claims it, or an
   * unknown host. Null when the remote names no host.
   */
  readonly recognizeRemote: (remoteUrl: string) => SourceControlProviderInfo | null;
  /** `normalizeGitRemoteUrl`, in the spelling the remote's host uses on the web. */
  readonly repositoryKeyFromRemote: (remoteUrl: string) => string;
  readonly canonicalRepositoryKey: (key: string) => string;
  /** The host that has more than one spelling of `key`, if any does. */
  readonly findByRepositoryKey: (key: string) => SourceControlDefinition | undefined;
}

function httpUrl(value: string): URL | null {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url : null;
  } catch {
    return null;
  }
}

function inOrder(
  definitions: ReadonlyArray<SourceControlDefinition>,
  firstKinds: ReadonlyArray<SourceControlProviderKind> | undefined,
): ReadonlyArray<SourceControlDefinition> {
  const first = (firstKinds ?? []).flatMap(
    (kind) => definitions.find((definition) => definition.kind === kind) ?? [],
  );
  return [...first, ...definitions.filter((definition) => !first.includes(definition))];
}

/**
 * `definitions` sets display order and the fallback for repositories with an unknown host.
 * Claim host-specific URL routes before hosts that accept them on any hostname.
 * Remote recognition needs a separate order because one hostname can carry several hosts' labels.
 */
export function makeSourceControlDefinitionRegistry(
  definitions: ReadonlyArray<SourceControlDefinition>,
  options?: {
    readonly claimChangeRequestUrlsFirst?: ReadonlyArray<SourceControlProviderKind>;
    readonly recognizeRemotesIn?: ReadonlyArray<SourceControlProviderKind>;
  },
): SourceControlDefinitionRegistry {
  const byKind = new Map<string, SourceControlDefinition>();
  for (const definition of definitions) {
    if (byKind.has(definition.kind)) {
      throw new Error(`Source control host '${definition.kind}' is defined more than once.`);
    }
    byKind.set(definition.kind, definition);
  }
  const claimOrder = inOrder(definitions, options?.claimChangeRequestUrlsFirst);
  const recognitionOrder = inOrder(definitions, options?.recognizeRemotesIn);
  // Keys persisted before paths had one spelling still compare equal.
  const canonicalKeyPath = (key: string) => {
    const slash = key.indexOf("/");
    return slash < 0
      ? key
      : `${key.slice(0, slash)}/${canonicalRepositoryPath(key.slice(slash + 1))}`;
  };
  const repositoryKeyOwner = (written: string) => {
    const key = canonicalKeyPath(written);
    for (const definition of definitions) {
      const canonical = definition.canonicalRepositoryKey?.(key);
      if (canonical != null) return { definition, canonical };
    }
    return undefined;
  };
  const remoteOwner = (remote: GitRemoteHost) =>
    recognitionOrder.find((definition) => definition.recognizeRemote(remote) !== null);
  const parseChangeRequestUrl = (value: string): ParsedChangeRequest | null => {
    const url = httpUrl(value);
    if (url === null) return null;
    for (const definition of claimOrder) {
      const link = definition.parseChangeRequestUrl(url);
      if (link !== null) return { definition, link };
    }
    return null;
  };
  return {
    get: (kind) =>
      (kind == null ? definitions[0] : byKind.get(kind)) ?? UNKNOWN_SOURCE_CONTROL_CLIENT,
    find: (kind) => byKind.get(kind),
    findByPublicHost: (hostname) => {
      const host = hostname.toLowerCase();
      return definitions.find((definition) => definition.publicHost === host);
    },
    findByPublicDomain: (hostname) => {
      const host = hostname.toLowerCase();
      return definitions.find(
        (definition) =>
          definition.publicHost !== null &&
          (host === definition.publicHost || host.endsWith(`.${definition.publicHost}`)),
      );
    },
    parseChangeRequestUrl,
    parseIssueUrl: (value, kind) => {
      const url = httpUrl(value);
      if (url === null) return null;
      const preferred = kind === undefined ? undefined : byKind.get(kind);
      for (const definition of kind === undefined ? claimOrder : preferred ? [preferred] : []) {
        const link = definition.parseIssueUrl?.(url, preferred !== undefined) ?? null;
        if (link !== null) return { definition, link };
      }
      return null;
    },
    parseCommitUrl: (value, kind) => {
      const url = httpUrl(value);
      if (url === null) return null;
      const preferred = kind === undefined ? undefined : byKind.get(kind);
      for (const definition of kind === undefined ? claimOrder : preferred ? [preferred] : []) {
        const link = definition.parseCommitUrl?.(url, preferred !== undefined);
        if (link != null) return { definition, link };
      }
      return null;
    },
    repositoryUrlFromPage: (value) => {
      const url = httpUrl(value);
      if (url === null) return null;
      // A recognized host's paths are its own, so another host's any-host route never rewrites them.
      const remote = parseGitRemoteHost(value);
      const owner = remote === null ? undefined : remoteOwner(remote);
      if (owner) return owner.repositoryUrlFromPage?.(url, true) ?? null;
      // Elsewhere a path ending in `.git` is already a clone URL, whatever routes it contains.
      if (url.pathname.replace(/\/$/u, "").endsWith(".git")) return null;
      // On an unrecognized host, only rewrite when every route that matches agrees. A route that
      // answers with the page itself says it may already be the clone URL.
      const [repositoryUrl, ...others] = new Set(
        claimOrder.flatMap((definition) => definition.repositoryUrlFromPage?.(url, false) ?? []),
      );
      return repositoryUrl !== undefined && repositoryUrl !== url.href && others.length === 0
        ? repositoryUrl
        : null;
    },
    recognizeRemote: (remoteUrl) => {
      const remote = parseGitRemoteHost(remoteUrl);
      if (remote === null) return null;
      for (const definition of recognitionOrder) {
        const provider = definition.recognizeRemote(remote);
        if (provider !== null) return provider;
      }
      return unknownRemoteProvider(remote);
    },
    repositoryKeyFromRemote: (remoteUrl) => {
      const key = normalizeGitRemoteUrl(remoteUrl);
      const written = parseGitRemoteRepository(remoteUrl, { keepGitSuffix: true });
      if (written === null) return key;
      for (const definition of definitions) {
        const spelled = definition.repositoryKeyFromRemote?.(`${written.host}/${written.path}`);
        if (spelled != null) return spelled;
      }
      return key;
    },
    canonicalRepositoryKey: (key) => repositoryKeyOwner(key)?.canonical ?? canonicalKeyPath(key),
    findByRepositoryKey: (key) => repositoryKeyOwner(key)?.definition,
  };
}
