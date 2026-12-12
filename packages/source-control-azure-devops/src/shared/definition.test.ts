import {
  makeSourceControlDefinitionRegistry,
  parseGitRemoteHost,
} from "@t3tools/source-control-core/shared/definition";
import { describe, expect, it } from "vite-plus/test";

import { definition } from "./definition.ts";

const parse = (url: string) => definition.parseChangeRequestUrl(new URL(url));

describe("Azure DevOps change request URLs", () => {
  it("reads both hosted URL forms", () => {
    expect(parse("https://dev.azure.com/acme/platform/_git/t3code/pullrequest/17")).toEqual({
      host: "dev.azure.com",
      repository: "acme/platform/_git/t3code",
      number: 17,
      repositoryUrl: "https://dev.azure.com/acme/platform/_git/t3code",
    });
    expect(
      parse("https://acme.visualstudio.com/platform/_git/t3code/pullrequest/17"),
    ).toMatchObject({
      host: "acme.visualstudio.com",
      repository: "platform/_git/t3code",
      number: 17,
    });
  });

  it.each([
    ["ssh.dev.azure.com", "v3/org/project/web"],
    ["dev.azure.com", "org/project/_git/web"],
  ])("builds a canonical browser URL from the remote %s/%s", (host, repository) => {
    expect(definition.changeRequestUrl({ host, repository, number: 42 })).toBe(
      "https://dev.azure.com/org/project/_git/web/pullrequest/42",
    );
  });

  it("keeps an Azure DevOps Server's HTTP origin and builds below a web URL", () => {
    expect(
      definition.changeRequestUrl({
        host: "scm.example.test",
        repository: "tfs/collection/project/_git/repo",
        number: 124,
        remoteUrl: "http://dummy:secret@scm.example.test:8080/tfs/Collection/Project/_git/Repo",
      }),
    ).toBe("http://scm.example.test:8080/tfs/collection/project/_git/repo/pullrequest/124");
    expect(
      definition.changeRequestUrl({
        host: "dev.azure.com",
        repository: "acme/project/_git/web",
        number: 43,
        webUrl: "https://dev.azure.com/acme/project/_git/web",
      }),
    ).toBe("https://dev.azure.com/acme/project/_git/web/pullrequest/43");
  });
});

describe("Azure DevOps remotes", () => {
  it("recognises the SSH clone hosts as well as the web ones", () => {
    for (const remote of [
      "git@ssh.dev.azure.com:v3/org/project/repo",
      "ssh://git@ssh.dev.azure.com:22/v3/org/project/repo",
      "ssh.dev.azure.com:v3/Org/My Project/My Repo",
      "git@vs-ssh.visualstudio.com:v3/org/project/repo",
      "https://org@dev.azure.com/org/project/_git/repo",
    ]) {
      expect(definition.recognizeRemote(parseGitRemoteHost(remote)!)?.kind, remote).toBe(
        "azure-devops",
      );
    }
    expect(
      definition.recognizeRemote(parseGitRemoteHost("https://azure.example/o/p/_git/r")!),
    ).toBeNull();
  });
});

describe("Azure DevOps repository keys", () => {
  const registry = makeSourceControlDefinitionRegistry([definition]);

  it("gives a repository the same key over SSH as over HTTPS", () => {
    for (const remote of [
      "git@ssh.dev.azure.com:v3/T3Tools/Platform/T3Code",
      "ssh://git@ssh.dev.azure.com:22/v3/T3Tools/Platform/T3Code",
      "https://T3Tools@dev.azure.com/T3Tools/Platform/_git/T3Code",
    ]) {
      expect(registry.repositoryKeyFromRemote(remote), remote).toBe(
        "dev.azure.com/t3tools/platform/_git/t3code",
      );
    }
  });

  it("gives a project with spaces in its name the same key over SSH as over HTTPS", () => {
    for (const remote of [
      "git@ssh.dev.azure.com:v3/Org/My Project/My Repo",
      "ssh.dev.azure.com:v3/Org/My Project/My Repo",
      "https://dev.azure.com/Org/My%20Project/_git/My%20Repo",
    ]) {
      expect(registry.repositoryKeyFromRemote(remote), remote).toBe(
        "dev.azure.com/org/my%20project/_git/my%20repo",
      );
    }
  });

  it("compares every spelling on dev.azure.com", () => {
    for (const key of [
      "ssh.dev.azure.com/v3/org/project/repo",
      "vs-ssh.visualstudio.com/v3/org/project/repo",
      "org.visualstudio.com/project/_git/repo",
      "org.visualstudio.com/defaultcollection/project/_git/repo",
      "dev.azure.com/org/project/_git/repo",
    ]) {
      expect(registry.canonicalRepositoryKey(key), key).toBe("dev.azure.com/org/project/_git/repo");
      expect(registry.findByRepositoryKey(key), key).toBe(definition);
    }
    // A repository named like its project may leave the project out of its URL.
    for (const key of [
      "dev.azure.com/org/_git/repo",
      "dev.azure.com/org/defaultcollection/_git/repo",
      "org.visualstudio.com/_git/repo",
      "org.visualstudio.com/defaultcollection/_git/repo",
    ]) {
      expect(registry.canonicalRepositoryKey(key), key).toBe("dev.azure.com/org/repo/_git/repo");
    }
    expect(registry.findByRepositoryKey("tfs/foo.visualstudio.com/_git/repo")).toBeUndefined();
    expect(registry.canonicalRepositoryKey("tfs.example/c/p/_git/r")).toBe(
      "tfs.example/c/p/_git/r",
    );
    expect(registry.findByRepositoryKey("tfs.example/c/p/_git/r")).toBeUndefined();
  });

  it("builds a canonical URL from a shorthand repository path", () => {
    expect(
      definition.changeRequestUrl({
        host: "org.visualstudio.com",
        repository: "defaultcollection/_git/repo",
        number: 7,
      }),
    ).toBe("https://dev.azure.com/org/repo/_git/repo/pullrequest/7");
  });
});

describe("Azure DevOps issue URLs", () => {
  it("parses project work item URLs on hosted and legacy servers", () => {
    // A legacy host keeps the organization in its name, and so does its work item URL.
    expect(
      definition.parseIssueUrl?.(
        new URL("https://acme.visualstudio.com/Web%20App/_workitems/edit/9"),
      ),
    ).toEqual({
      host: "acme.visualstudio.com",
      scope: "web app",
      scopeAlias: "defaultcollection/web app",
      key: "9",
    });
    expect(
      definition.parseIssueUrl?.(
        new URL("https://acme.visualstudio.com/DefaultCollection/Web%20App/_workitems/edit/9"),
      ),
    ).toEqual({
      host: "acme.visualstudio.com",
      scope: "defaultcollection/web app",
      scopeAlias: "web app",
      key: "9",
    });
    expect(
      definition.parseIssueUrl?.(new URL("https://dev.azure.com/acme/_workitems/edit/9")),
    ).toBeNull();
  });
});
