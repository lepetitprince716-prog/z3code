import { describe, expect, it } from "vite-plus/test";
import * as Schema from "effect/Schema";

import { SignInUrl } from "./providerSetup.ts";

describe("sign-in URLs", () => {
  it("accepts web pages and rejects executable URLs", () => {
    const decode = Schema.decodeUnknownSync(SignInUrl);
    expect(decode("https://example.org/login")).toBe("https://example.org/login");
    expect(() => decode("javascript:alert(document.domain)")).toThrow();
  });
});
