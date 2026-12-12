import { describe, expect, it } from "vite-plus/test";

import { definition } from "./definition.ts";

describe("TanStack Source definition", () => {
  it("reads pull requests and commits only on its own host", () => {
    expect(
      definition.parseCommitUrl?.(
        new URL(
          "https://source.tanstack.com/@TanStack/router/commit/cebaf84a4fe3776f27359ef1d978f0650d6b0e51",
        ),
      ),
    ).toMatchObject({ repository: "tanstack/router" });
    for (const url of [
      "https://github.com/TanStack/router/pull/1",
      "https://source.tanstack.com.evil.test/@TanStack/router/pull/1",
      "https://source.tanstack.com/@TanStack/router/pull/0",
    ])
      expect(definition.parseChangeRequestUrl(new URL(url)), url).toBeNull();
    // Some clients send the owner's `@` percent-encoded.
    expect(
      definition.parseIssueUrl?.(new URL("https://source.tanstack.com/%40TanStack/ai/issues/12")),
    ).toEqual({ host: "source.tanstack.com", scope: "tanstack/ai", key: "12" });
  });

  it("files a private pull request's companion link under the public repository", () => {
    expect(
      definition.parseChangeRequestUrl(
        new URL("https://source.tanstack.com/@acme/web.private/pull/42"),
      ),
    ).toMatchObject({
      host: "source.tanstack.com",
      repository: "acme/web",
      number: 42,
      repositoryUrl: "https://source.tanstack.com/@acme/web",
    });
    expect(
      definition.changeRequestUrl({
        host: "source.tanstack.com",
        repository: "acme/web.private",
        number: 42,
        webUrl: "https://source.tanstack.com/@acme/web.private",
      }),
    ).toBe("https://source.tanstack.com/@acme/web/pull/42");
  });

  it.each(["@tanstack/router", "tanstack/router.private"])(
    "keys %s as the API's owner/name",
    (repository) => {
      expect(definition.canonicalRepositoryKey?.(`source.tanstack.com/${repository}`)).toBe(
        "source.tanstack.com/tanstack/router",
      );
      expect(definition.canonicalRepositoryKey?.(`github.com/${repository}`)).toBeNull();
    },
  );
});
