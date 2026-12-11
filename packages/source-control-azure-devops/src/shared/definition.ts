import { SourceControlProviderKind } from "@t3tools/contracts";
import {
  changeRequestUrlBelow,
  defineSourceControl,
  parseChangeRequestPath,
  parseIssuePath,
  parseCommitPath,
  remoteWebOrigin,
} from "@t3tools/source-control-core/shared/definition";
import { icon } from "./icon.ts";

// Azure DevOps Server runs on any hostname; its `_git` route identifies it.
const CHANGE_REQUEST_PATH = /^\/((?:[^/]+\/)*_git\/[^/]+)\/pullrequest\/(\d+)(?:\/|$)/u;
const COMMIT_PATH = /^\/((?:[^/]+\/)*_git\/[^/]+)\/commit\/([0-9a-f]+)\/?$/iu;
// Work items belong to the project: /{organization}/{project}/_workitems/edit/{id}.
const WORK_ITEM_PATH = /^\/([^/]+\/[^/]+)\/_workitems\/edit\/(\d+)(?:\/|$)/u;
// A legacy organization is its hostname: https://{organization}.visualstudio.com/{project}/...
const LEGACY_WORK_ITEM_PATH = /^\/([^/]+)\/_workitems\/edit\/(\d+)(?:\/|$)/u;

// `ssh.dev.azure.com` is the default SSH clone host (git@ssh.dev.azure.com:v3/org/project/repo),
// so any `*.dev.azure.com` subdomain is Azure. Legacy hosts stay under `.visualstudio.com`,
// including `vs-ssh.visualstudio.com`.
function isAzureHostname(hostname: string): boolean {
  return (
    hostname === "dev.azure.com" ||
    hostname.endsWith(".dev.azure.com") ||
    hostname.endsWith(".visualstudio.com")
  );
}

/**
 * Azure alone addresses one repository under two names that share no part: `ssh.dev.azure.com` and
 * `v3/{org}/{project}/{repo}` over SSH, against `dev.azure.com` and `{org}/{project}/_git/{repo}`
 * everywhere a person sees it. A project cloned over SSH would otherwise be a different repository
 * to every comparison made against a pull request URL, which arrives in the web spelling.
 */
function repositoryKeyFromRemote(key: string): string | null {
  const match =
    /^(ssh\.dev\.azure\.com|vs-ssh\.visualstudio\.com)\/v3\/([^/]+)\/([^/]+)\/([^/]+)$/u.exec(key);
  if (match === null) {
    // Azure takes a name as written, so its keys keep the `.git` other hosts drop.
    return isAzureHostname(key.split("/", 1)[0]!) ? key : null;
  }
  const [, host, organization, project, repository] = match;
  return host === "ssh.dev.azure.com"
    ? `dev.azure.com/${organization}/${project}/_git/${repository}`
    : `${organization}.visualstudio.com/${project}/_git/${repository}`;
}

/** Every spelling of an Azure DevOps Services repository, on `dev.azure.com`. */
function canonicalRepositoryKey(key: string): string | null {
  const canonical = key
    .replace(
      /^(?:ssh\.dev\.azure\.com|vs-ssh\.visualstudio\.com)\/v3\/([^/]+)\/([^/]+)\/([^/]+)$/u,
      "dev.azure.com/$1/$2/_git/$3",
    )
    .replace(
      /^([^./]+)\.visualstudio\.com\/(?:defaultcollection\/)?((?:[^/]+\/)?_git\/[^/]+)$/u,
      "dev.azure.com/$1/$2",
    )
    // Shorthand URLs omit a project named like its repository; DefaultCollection is reserved.
    .replace(/^(dev\.azure\.com\/[^/]+)\/(?:defaultcollection\/)?_git\/([^/]+)$/u, "$1/$2/_git/$2");
  return canonical.startsWith("dev.azure.com/") ? canonical : null;
}

function decodeUrlPathSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

const KIND = SourceControlProviderKind.make("azure-devops");

export const definition = defineSourceControl({
  kind: KIND,
  label: "Azure DevOps",
  icon,
  // `az repos` reads need the checkout's organization and project, so a bare hostname names no
  // repository this client can act on.
  publicHost: null,
  defaultCloneTransport: "ssh",
  changeRequestUrl: ({ host, repository, number, remoteUrl, webUrl }) => {
    if (webUrl) return changeRequestUrlBelow(webUrl, `pullrequest/${number}`);
    const key = `${host}/${repository}`.toLowerCase();
    const [canonicalHost = host, ...path] = (canonicalRepositoryKey(key) ?? key).split("/");
    return `${remoteWebOrigin(canonicalHost, remoteUrl)}/${path.join("/")}/pullrequest/${number}`;
  },
  parseCommitUrl: (url) => parseCommitPath(url, COMMIT_PATH),
  // Servers on different ports are different servers, so a port stays in the link.
  parseChangeRequestUrl: (url) => {
    const link = parseChangeRequestPath(url, CHANGE_REQUEST_PATH);
    return link === null || url.port === "" ? link : { ...link, authority: url.host.toLowerCase() };
  },
  // A project named with spaces arrives percent-encoded; the binding it is matched against is not.
  parseIssueUrl: (url) => {
    const legacy = url.hostname.toLowerCase().endsWith(".visualstudio.com");
    const link =
      parseIssuePath(url, WORK_ITEM_PATH) ??
      (legacy ? parseIssuePath(url, LEGACY_WORK_ITEM_PATH) : null);
    if (link === null) return null;
    const scope = link.scope.split("/").map(decodeUrlPathSegment).join("/").toLowerCase();
    if (!legacy) return { ...link, scope };
    // On legacy hosts the default collection is optional in a work item URL.
    const scopeAlias =
      /^defaultcollection\/([^/]+)$/u.exec(scope)?.[1] ??
      (scope.includes("/") ? undefined : `defaultcollection/${scope}`);
    return { ...link, scope, ...(scopeAlias === undefined ? {} : { scopeAlias }) };
  },
  recognizeRemote: ({ host, hostname }) =>
    isAzureHostname(hostname)
      ? { kind: KIND, name: "Azure DevOps", baseUrl: `https://${host}` }
      : null,
  repositoryKeyFromRemote,
  canonicalRepositoryKey,
});
