import { expect, it } from "vite-plus/test";
import {
  appContentSecurityPolicy,
  attachmentContentSecurityPolicy,
  inlineScripts,
  scriptHashes,
} from "./contentSecurityPolicy.ts";

it("hashes only inline script bodies and preserves significant whitespace", () => {
  expect(
    inlineScripts(
      '<script> a\r\n</script><script src="app.js">b</script><script type="module">c</script>',
    ),
  ).toEqual([" a\n", "c"]);
  expect(scriptHashes("<script>abc</script>")).toEqual([
    "ungWv48Bz+pBQUDeXa4iI7ADYaOWF3qctBD/YfIAFa0=",
  ]);
});

it("restricts workers and scripts to the app and frames to linked workstations", () => {
  const local = appContentSecurityPolicy(["abc="], []);
  expect(local.split("; ")).toEqual([
    "default-src 'none'",
    "script-src 'self' 'wasm-unsafe-eval' 'sha256-abc='",
    "style-src 'self' 'unsafe-inline'",
    "connect-src 'self'",
    "frame-src 'self' data:",
    "worker-src 'self'",
    "manifest-src 'self'",
    "img-src 'self' data: blob:",
    "media-src 'self' data: blob:",
    "font-src 'self' data: blob:",
    "base-uri 'none'",
    "form-action 'none'",
    "object-src 'none'",
    "frame-ancestors 'none'",
  ]);
  const remote = appContentSecurityPolicy(["abc="], ["https://one.test", "http://two.test:8080"]);
  expect(remote.split("; ")).toEqual(
    local
      .split("; ")
      .map((entry) =>
        /^(connect|img|media)-src /.test(entry)
          ? entry + " https://one.test wss://one.test http://two.test:8080 ws://two.test:8080"
          : entry.startsWith("frame-src ")
            ? entry + " https://one.test http://two.test:8080"
            : entry,
      ),
  );
});

it("allows only the scroll helper in an isolated HTML attachment", () => {
  const policy = attachmentContentSecurityPolicy(["abc="]);
  expect(policy.split("; ")).toEqual([
    "default-src 'none'",
    "script-src 'sha256-abc='",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' data: blob:",
    "font-src 'self' data: blob:",
    "frame-ancestors 'self'",
    "sandbox allow-scripts allow-forms allow-popups allow-downloads",
  ]);
  expect(attachmentContentSecurityPolicy([])).toContain("script-src 'none'");
  expect(attachmentContentSecurityPolicy(["abc="], "https://one.test")).toBe(
    policy.replace("frame-ancestors 'self'", "frame-ancestors 'self' https://one.test"),
  );
});
