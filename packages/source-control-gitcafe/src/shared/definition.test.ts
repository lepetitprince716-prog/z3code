import {
  makeSourceControlDefinitionRegistry,
  parseGitRemoteHost,
} from "@t3tools/source-control-core/shared/definition";
import { describe, expect, it } from "vite-plus/test";

import { definition } from "./definition.ts";

const registry = makeSourceControlDefinitionRegistry([definition]);
const parse = (url: string) => registry.parseChangeRequestUrl(url)?.link ?? null;

describe("GitCafe change request URLs", () => {
  it.each(["git.cafe"])("reads repository and number on %s", (host) => {
    for (const repository of ["web", "pull", "pulls"]) {
      for (const route of ["pull", "pulls"]) {
        const url = `https://${host}/Acme/${repository}/${route}/42/files?w=1#diff`;
        expect(parse(url)).toMatchObject({
          host,
          repository: `acme/${repository}`,
          number: 42,
        });
      }
    }
  });

  it("rejects invalid GitCafe references and other URLs", () => {
    for (const url of [
      "https://github.com/team/repo/pull/7",
      "https://forge.example/team/repo/pulls/7",
      "https://not.git.cafe/team/repo/pull/7",
      "https://git.cafe.evil.test/team/repo/pull/7",
      "https://git.cafe/tfs/collection/project/_git/repo/pullrequest/7",
      "https://git.cafe/team/repo/pull/0",
      "https://git.cafe/team/repo/pulls/9007199254740992",
      "https://staging.git.cafe/team/repo/pull/7suffix",
      "ftp://git.cafe/team/repo/pull/7",
      "not a url",
    ]) {
      expect(parse(url), url).toBeNull();
    }
  });
});

describe("GitCafe remotes", () => {
  it("recognises its own hosts only, without a port", () => {
    expect(definition.recognizeRemote(parseGitRemoteHost("https://git.cafe:8443/a/b")!)).toEqual({
      kind: "gitcafe",
      name: "GitCafe",
      baseUrl: "https://git.cafe",
    });
    expect(
      definition.recognizeRemote(parseGitRemoteHost("noreply@staging.git.cafe:team/repo.git")!)
        ?.kind,
    ).toBe("gitcafe");
    expect(definition.recognizeRemote(parseGitRemoteHost("https://cafe.example/a/b")!)).toBeNull();
  });
});

describe("GitCafe issue URLs", () => {
  it("parses issue links on GitCafe hosts only", () => {
    for (const host of ["git.cafe", "staging.git.cafe"]) {
      expect(
        definition.parseIssueUrl(new URL(`https://${host}/Acme/Web/issues/42#comment-1`)),
      ).toEqual({ host, scope: "acme/web", key: "42" });
    }
    expect(definition.parseIssueUrl(new URL("https://git.cafe/acme/%57eb/issues/42"))).toEqual({
      host: "git.cafe",
      scope: "acme/web",
      key: "42",
    });
    for (const url of [
      "https://github.com/acme/web/issues/42",
      "https://not.git.cafe/acme/web/issues/42",
      "https://git.cafe.evil.test/acme/web/issues/42",
      "https://git.cafe/acme/web/pull/42",
      "https://git.cafe/acme/web/issues/0",
      "https://git.cafe/acme/web/issues/42suffix",
      "https://git.cafe/acme/w%2Feb/issues/42",
      "ftp://git.cafe/acme/web/issues/42",
    ]) {
      expect(definition.parseIssueUrl(new URL(url)), url).toBeNull();
    }
  });
});
