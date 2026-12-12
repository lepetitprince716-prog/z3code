import { SourceControlProviderKind } from "@t3tools/contracts";
import {
  defineSourceControl,
  type ParsedChangeRequestUrl,
} from "@t3tools/source-control-core/shared/definition";
import { icon } from "./icon.ts";

/** Origin's git host; its browser pages live under `cursor.com/codebase` instead. */
const CURSOR_ORIGIN_GIT_HOST = "origin.cursor.com";
const CURSOR_ORIGIN_WEB_BASE_URL = "https://cursor.com/codebase";
const CHANGE_REQUEST_PATH = /^\/codebase\/([^/]+\/[^/]+)\/pull\/(\d+)(?:\/|$)/u;
const REPOSITORY_PAGE_PATH =
  /^\/codebase\/([^/]+\/[^/]+?)(?:\/(?:tree|blob|commits|pulls?)(?:\/|$)|\/?$)/u;

const KIND = SourceControlProviderKind.make("cursor-origin");

/** A cursor.com page names a repository on Origin's git host, which is what projects key under. */
function parseChangeRequestUrl(url: URL): ParsedChangeRequestUrl | null {
  const hostname = url.hostname.toLowerCase();
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (hostname !== "cursor.com" && hostname !== "www.cursor.com") return null;
  const match = CHANGE_REQUEST_PATH.exec(url.pathname);
  const repository = match?.[1];
  const number = Number(match?.[2]);
  return repository && Number.isSafeInteger(number) && number > 0
    ? {
        host: CURSOR_ORIGIN_GIT_HOST,
        repository: repository.toLowerCase(),
        number,
        repositoryUrl: `${CURSOR_ORIGIN_WEB_BASE_URL}/${repository}`,
      }
    : null;
}

export const definition = defineSourceControl({
  kind: KIND,
  label: "Cursor Origin",
  icon,
  publicHost: CURSOR_ORIGIN_GIT_HOST,
  defaultCloneTransport: "https",
  changeRequestUrl: ({ repository, number }) =>
    `${CURSOR_ORIGIN_WEB_BASE_URL}/${repository}/pull/${number}`,
  parseChangeRequestUrl,
  repositoryUrlFromPage: (url) => {
    const hostname = url.hostname.toLowerCase();
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (hostname !== "cursor.com" && hostname !== "www.cursor.com") return null;
    const repository = REPOSITORY_PAGE_PATH.exec(url.pathname)?.[1];
    if (!repository || repository.split("/").some((segment) => /^\.+$/u.test(segment))) {
      return null;
    }
    return `https://${CURSOR_ORIGIN_GIT_HOST}/${repository}`;
  },
  recognizeRemote: ({ hostname }) =>
    hostname === CURSOR_ORIGIN_GIT_HOST
      ? { kind: KIND, name: "Cursor Origin", baseUrl: CURSOR_ORIGIN_WEB_BASE_URL }
      : null,
});
