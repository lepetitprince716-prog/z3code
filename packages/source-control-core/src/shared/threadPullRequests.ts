import type {
  OrchestrationV2AppThread,
  ThreadLinkedPullRequest,
  ThreadPullRequestKey,
  ThreadPullRequestLink,
} from "@t3tools/contracts";
import { canonicalRepositoryPath } from "@t3tools/shared/git";

import type { SourceControlDefinitionRegistry } from "./definition.ts";

type ThreadPullRequestKeySource = ThreadPullRequestKey & {
  readonly authority?: string;
  readonly url?: string;
};

/**
 * Thread pull request identity reads a link's URL through the hosts in `registry`, so each side
 * binds these once to its own registry.
 */
export function makeThreadPullRequests(
  registry: Pick<
    SourceControlDefinitionRegistry,
    "parseChangeRequestUrl" | "canonicalRepositoryKey" | "findByRepositoryKey"
  >,
) {
  const parse = (url: string) => registry.parseChangeRequestUrl(url)?.link ?? null;

  function normalizeThreadPullRequestKey(key: ThreadPullRequestKeySource): ThreadPullRequestKey {
    const parsed = key.url === undefined ? null : parse(key.url);
    const authority =
      key.authority ??
      (parsed?.repository === canonicalRepositoryPath(key.repository.trim()) &&
      parsed.number === key.number
        ? parsed.authority
        : undefined);
    const canonical = registry.canonicalRepositoryKey(
      `${(authority ?? key.host).trim().toLowerCase()}/${key.repository.trim().toLowerCase()}`,
    );
    const separator = canonical.indexOf("/");
    return {
      host: canonical.slice(0, separator),
      repository: canonical.slice(separator + 1),
      number: key.number,
    };
  }

  function legacyThreadPullRequestKey(
    linked: Pick<ThreadLinkedPullRequest, "repository" | "number" | "url">,
    fallbackHost?: string,
  ): ThreadPullRequestKey {
    const parsed = parse(linked.url);
    if (parsed !== null && parsed.number === linked.number) {
      if (
        parsed.authority !== undefined ||
        registry.findByRepositoryKey(`${parsed.host}/${parsed.repository}`) !== undefined
      ) {
        return normalizeThreadPullRequestKey(parsed);
      }
    }
    let host = fallbackHost;
    if (host === undefined) {
      try {
        host = new URL(linked.url).hostname;
      } catch {
        host = "unknown";
      }
    }
    return {
      host: host.trim().toLowerCase() || "unknown",
      repository: linked.repository.trim().toLowerCase(),
      number: linked.number,
    };
  }

  function threadPullRequestKeysEqual(
    left: ThreadPullRequestKeySource,
    right: ThreadPullRequestKeySource,
  ): boolean {
    return threadPullRequestKeyOf(left) === threadPullRequestKeyOf(right);
  }

  // Clients re-derive chains and badges on each render, and normalizing parses the
  // link's URL. Both links and their arrays keep identity until a link changes.
  const normalizedKeys = new WeakMap<ThreadPullRequestKeySource, ThreadPullRequestKey>();
  function normalizedKeyOf(key: ThreadPullRequestKeySource): ThreadPullRequestKey {
    let normalized = normalizedKeys.get(key);
    if (normalized === undefined) {
      normalized = normalizeThreadPullRequestKey(key);
      normalizedKeys.set(key, normalized);
    }
    return normalized;
  }

  function threadPullRequestKeyOf(key: ThreadPullRequestKeySource): string {
    const normalized = normalizedKeyOf(key);
    return `${normalized.host}/${normalized.repository}#${normalized.number}`;
  }

  /** Older V2 event payloads stored one link; an explicit empty array means it was unlinked. */
  function threadPullRequestsOf(thread: {
    readonly pullRequests?: ReadonlyArray<ThreadPullRequestLink> | undefined;
    readonly linkedPullRequest?: ThreadLinkedPullRequest | null | undefined;
  }): ReadonlyArray<ThreadPullRequestLink> {
    if (thread.pullRequests !== undefined) return thread.pullRequests;
    const linked = thread.linkedPullRequest;
    return linked == null
      ? []
      : [
          {
            ...legacyThreadPullRequestKey(linked),
            url: linked.url,
            source: "manual",
            linkedAt: "1970-01-01T00:00:00.000Z",
            snapshot: null,
            stack: null,
          },
        ];
  }

  function applyThreadPullRequestLinkUpdate(
    thread: OrchestrationV2AppThread,
    updated: ThreadPullRequestLink,
  ): OrchestrationV2AppThread {
    // Links stored before a forge's key canonicalization widened (a TanStack Source companion
    // repository) can name one pull request twice; the update stands for both.
    let replaced = false;
    return {
      ...thread,
      pullRequests: threadPullRequestsOf(thread).flatMap((link) => {
        if (!threadPullRequestKeysEqual(link, updated)) return [link];
        if (replaced) return [];
        replaced = true;
        return [updated];
      }),
    };
  }

  return {
    threadPullRequestKeysEqual,
    threadPullRequestsOf,
    applyThreadPullRequestLinkUpdate,
  };
}
