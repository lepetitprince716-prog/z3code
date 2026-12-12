import { SourceControlProviderKind } from "@t3tools/contracts";
import {
  changeRequestUrlBelow,
  defineSourceControl,
  parseChangeRequestPath,
  parseCommitPath,
  parseIssuePath,
  repositoryUrlFromPagePath,
} from "@t3tools/source-control-core/shared/definition";
import { icon } from "./icon.ts";

/** GitCafe has no self-hosted installs: production and staging are its only hosts. */
const GITCAFE_HOSTS = new Set(["git.cafe", "staging.git.cafe"]);

/** GitCafe serves pull requests at `/pull/<n>` and redirects the older `/pulls/<n>` there. */
const CHANGE_REQUEST_PATH = /^\/([^/]+\/[^/]+)\/pulls?\/(\d+)(?:\/|$)/u;
const COMMIT_PATH = /^\/([^/]+\/[^/]+)\/commit\/([0-9a-f]+)\/?$/iu;
const ISSUE_PATH = /^\/([^/]+\/[^/]+)\/issues\/(\d+)(?:\/|$)/u;
const REPOSITORY_PAGE_PATH = /^\/([^/]+\/[^/]+)\/(?:tree|blob)\/[^/]/u;

function parseChangeRequestUrl(url: URL) {
  return GITCAFE_HOSTS.has(url.hostname.toLowerCase())
    ? parseChangeRequestPath(url, CHANGE_REQUEST_PATH)
    : null;
}

const KIND = SourceControlProviderKind.make("gitcafe");

function decodeGitCafePath(path: string): string | null {
  try {
    const segments = path.split("/").map(decodeURIComponent);
    return segments.some((segment) => /[\s/]/u.test(segment)) ? null : segments.join("/");
  } catch {
    return null;
  }
}

export const definition = defineSourceControl({
  kind: KIND,
  label: "GitCafe",
  icon,
  publicHost: "git.cafe",
  defaultCloneTransport: "ssh",
  changeRequestUrl: ({ host, repository, number, webUrl }) =>
    webUrl
      ? changeRequestUrlBelow(webUrl, `pulls/${number}`)
      : `https://${host}/${repository}/pulls/${number}`,
  // `/pull/` and `/pulls/` are GitHub's and Forgejo's shapes too, so only GitCafe's own hosts
  // claim them.
  parseChangeRequestUrl,
  parseIssueUrl: (url) => {
    const link = GITCAFE_HOSTS.has(url.hostname.toLowerCase())
      ? parseIssuePath(url, ISSUE_PATH)
      : null;
    const scope = link && decodeGitCafePath(link.scope)?.toLowerCase();
    return link && scope ? { ...link, scope } : null;
  },
  parseCommitUrl: (url) =>
    GITCAFE_HOSTS.has(url.hostname.toLowerCase()) ? parseCommitPath(url, COMMIT_PATH) : null,
  repositoryUrlFromPage: (url) =>
    GITCAFE_HOSTS.has(url.hostname.toLowerCase())
      ? repositoryUrlFromPagePath(url, REPOSITORY_PAGE_PATH)
      : null,
  recognizeRemote: ({ hostname }) =>
    GITCAFE_HOSTS.has(hostname)
      ? { kind: KIND, name: "GitCafe", baseUrl: `https://${hostname}` }
      : null,
});
