import { SourceControlProviderKind } from "@t3tools/contracts";
import {
  changeRequestUrlBelow,
  defineSourceControl,
  parseChangeRequestPath,
  parseIssuePath,
  parseCommitPath,
  repositoryUrlFromPagePath,
  remoteWebOrigin,
} from "@t3tools/source-control-core/shared/definition";
import { icon } from "./icon.ts";

// Forgejo and Gitea run on any hostname, possibly mounted below a path.
const CHANGE_REQUEST_PATH = /^\/([^/]+(?:\/[^/]+)+)\/pulls\/(\d+)(?:\/|$)/u;
const COMMIT_PATH = /^\/([^/]+(?:\/[^/]+)+)\/commit\/([0-9a-f]+)\/?$/iu;
const ISSUE_PATH = /^\/([^/]+(?:\/[^/]+)+)\/issues\/(\d+)(?:\/|$)/u;
const REPOSITORY_PAGE_PATH = /^\/([^/]+(?:\/[^/]+)+?)\/src\/(?:branch|tag|commit)\/[^/]/u;

const KIND = SourceControlProviderKind.make("forgejo");

function isForgejoHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (
    host === "codeberg.org" ||
    host.split(".").includes("forgejo") ||
    host.split(".").includes("gitea")
  );
}

export const definition = defineSourceControl({
  kind: KIND,
  label: "Forgejo",
  icon,
  // Codeberg is the public Forgejo; any other server is self-hosted.
  publicHost: "codeberg.org",
  defaultCloneTransport: "https",
  // The server's resolved web URL wins; otherwise an HTTP remote on the same host names the
  // origin, which may carry a port. SSH remotes say nothing about the web origin.
  changeRequestUrl: ({ host, repository, number, remoteUrl, webUrl }) =>
    webUrl
      ? changeRequestUrlBelow(webUrl, `pulls/${number}`)
      : `${remoteWebOrigin(host, remoteUrl)}/${repository}/pulls/${number}`,
  // A server's identity includes its port, so the link carries it.
  parseChangeRequestUrl: (url) => {
    const link = parseChangeRequestPath(url, CHANGE_REQUEST_PATH);
    return link === null ? null : { ...link, authority: url.host.toLowerCase() };
  },
  // `/issues/` is too generic a path to believe from a host not named after Forgejo or Gitea,
  // unless a Forgejo project on that host vouches for it.
  parseIssueUrl: (url, known) =>
    known || isForgejoHost(url.hostname) ? parseIssuePath(url, ISSUE_PATH) : null,
  parseCommitUrl: (url) => parseCommitPath(url, COMMIT_PATH),
  repositoryUrlFromPage: (url, known) => {
    // A mount path may itself contain `src/branch/`, so a `.git` path is always the clone URL.
    if (url.pathname.replace(/\/$/u, "").endsWith(".git")) return null;
    const repositoryUrl = repositoryUrlFromPagePath(url, REPOSITORY_PAGE_PATH);
    // Elsewhere the same path is a GitLab project nested under groups named `src` and `branch`.
    return repositoryUrl === null || known ? repositoryUrl : url.href;
  },
  recognizeRemote: ({ remoteUrl, host, hostname }) =>
    isForgejoHost(hostname)
      ? {
          kind: KIND,
          name: "Forgejo",
          baseUrl: /^https?:/iu.test(remoteUrl) ? new URL(remoteUrl).origin : `https://${host}`,
        }
      : null,
});
