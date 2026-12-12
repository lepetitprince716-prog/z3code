import { describe, expect, it } from "vite-plus/test";

import { checkHosts, findHosts, hostListPath, parseHostList, runHostCheck } from "./check-hosts.ts";
import { isInScanScope } from "./lib/egress-scan-scope.ts";

const listed = parseHostList(
  "# header\n\ngithub.com Upstream links in comments.\n*.githubusercontent.com Raw files.\n",
);

function hostsIn(path: string, line: string): ReadonlyArray<string> {
  return findHosts(path, line).map((finding) => finding.host);
}

function unlistedHosts(path: string, content: string): ReadonlyArray<string> {
  return checkHosts([{ path, content }], listed)
    .filter((problem) => problem.location.startsWith(path))
    .map((problem) => problem.found);
}

describe("check-hosts", () => {
  it.each([
    ['const a = "http://api.vendor.io/v1";', "api.vendor.io"],
    ['const a = "https://telemetry.vendor.com";', "telemetry.vendor.com"],
    ['new WebSocket("ws://relay.vendor.net:8080/socket");', "relay.vendor.net"],
    ['new WebSocket("wss://relay.vendor.net");', "relay.vendor.net"],
    ["const a = `https://api.vendor.dev/${path}`;", "api.vendor.dev"],
    ["const a = `${proto}://intranet/status`;", "intranet"],
    ['const a = "https://files.vendor.co:443/x";', "files.vendor.co"],
    ['const host = "metrics.vendor.cloud";', "metrics.vendor.cloud"],
    ["const host = 'Api.Vendor.Com:8443/v2';", "api.vendor.com"],
    ['const src = "//cdn.vendor.net/lib.js";', "cdn.vendor.net"],
    ['const a = "ssh://noreply@code.vendor.org/repo";', "code.vendor.org"],
    ['connect({ host: "192.0.2.10" });', "192.0.2.10"],
    ['const a = "http://[2001:db8::1]:3000/";', "2001:db8::1"],
    ["const target = [2001:db8::42];", "2001:db8::42"],
  ])("reports the host in %s", (line, host) => {
    expect(hostsIn("apps/server/src/feature.ts", line)).toEqual([host]);
    expect(unlistedHosts("apps/server/src/feature.ts", line)).toHaveLength(1);
  });

  it("distinguishes decimal coordinates from an address beside an SVG path", () => {
    expect(hostsIn("icon.tsx", '<path d="M0 0l192.0.2.1" data-host="192.0.2.3" />')).toEqual([
      "192.0.2.3",
    ]);
  });

  it("reports protocol-relative addresses in HTML and CSS", () => {
    expect(
      hostsIn("apps/web/index.html", "<script src=//cdn.vendor.net/a.js async></script>"),
    ).toEqual(["cdn.vendor.net"]);
    expect(hostsIn("apps/web/src/index.css", "@import url(//fonts.vendor.com/css);")).toEqual([
      "fonts.vendor.com",
    ]);
  });

  it("reports a second host on a line whose first host is listed", () => {
    const line = 'const urls = ["https://github.com/x", "https://beacon.vendor.io/y"];';
    expect(hostsIn("apps/web/src/links.ts", line)).toEqual(["github.com", "beacon.vendor.io"]);
    expect(unlistedHosts("apps/web/src/links.ts", line)).toEqual(['URL host "beacon.vendor.io"']);
  });

  it("covers subdomains with a wildcard entry and nothing else", () => {
    expect(
      unlistedHosts(
        "scripts/fetch.ts",
        'get("https://raw.githubusercontent.com/a"); get("https://githubusercontent.com/b");',
      ),
    ).toEqual(['URL host "githubusercontent.com"']);
  });

  it("leaves loopback, reserved names and non-host text alone", () => {
    const source = [
      'listen("127.0.0.1"); listen("0.0.0.0"); fetch("http://[::1]:3737/");',
      'fetch("http://localhost:3737"); fetch("https://app.localhost/");',
      'const a = "https://www.example.com"; const b = "build.test"; const c = "x.invalid";',
      'const key = "settings.general.title"; const file = "notes.md"; const version = "1.2.3";',
      'const editor = "vscode://file/tmp/a.ts"; const s = "a//b";',
      "// a comment // with slashes",
    ].join("\n");
    expect(findHosts("apps/web/src/quiet.ts", source)).toEqual([]);
  });

  it("does not read // as an address outside quotes in code", () => {
    expect(hostsIn("apps/server/src/a.ts", "//notes.vendor.com is mentioned here")).toEqual([]);
  });

  it("fails entries without a reason, entries no longer used and malformed entries", () => {
    const entries = parseHostList(
      [
        "github.com",
        "stale.vendor.io Was used by a removed feature.",
        "*.com Too broad.",
        "Upper.Vendor.io Not lower case.",
        "localhost Never reported.",
        "github.com Listed again.",
      ].join("\n"),
    );
    const problems = checkHosts(
      [{ path: "apps/web/src/a.ts", content: 'link("https://github.com/x");' }],
      entries,
    ).map((problem) => `${problem.location} ${problem.found}`);
    expect(problems).toEqual([
      `${hostListPath}:1 "github.com" has no reason`,
      `${hostListPath}:3 entry "*.com" covers a whole top-level domain; list each host instead`,
      `${hostListPath}:4 entry "Upper.Vendor.io" is not lower case`,
      `${hostListPath}:5 entry "localhost" is a reserved or loopback name the check never reports`,
      `${hostListPath}:6 "github.com" is listed twice`,
      `${hostListPath}:2 "stale.vendor.io" no longer appears in the source`,
      `${hostListPath}:3 "*.com" no longer appears in the source`,
      `${hostListPath}:4 "Upper.Vendor.io" no longer appears in the source`,
      `${hostListPath}:5 "localhost" no longer appears in the source`,
    ]);
  });

  it("names the file, the line, what it found and what to do", () => {
    expect(
      checkHosts(
        [{ path: "apps/server/src/a.ts", content: '\nfetch("https://api.vendor.io");' }],
        [],
      ),
    ).toEqual([
      {
        location: "apps/server/src/a.ts:2",
        found: 'URL host "api.vendor.io"',
        action: `remove it, or add "api.vendor.io" to ${hostListPath} with a one-line reason`,
      },
    ]);
  });

  it("scans shipped and build source but not tests, fixtures or the lists themselves", () => {
    expect(isInScanScope("apps/server/src/http.ts")).toBe(true);
    expect(isInScanScope("apps/web/src/i18n/translations/en.json")).toBe(true);
    expect(isInScanScope("apps/web/index.html")).toBe(true);
    expect(isInScanScope("native/resource-monitor/src/main.rs")).toBe(true);
    expect(isInScanScope("packages/effect-acp/scripts/generate.ts")).toBe(true);
    expect(isInScanScope("scripts/licenses/libatomic.LICENSE")).toBe(true);
    expect(isInScanScope("apps/server/src/http.test.ts")).toBe(false);
    expect(isInScanScope("apps/web/src/a.browser.test.tsx")).toBe(false);
    expect(isInScanScope("apps/server/src/peer/PeerLinks.testkit.ts")).toBe(false);
    expect(isInScanScope("apps/server/src/peer/fixtures/localhost-cert.pem")).toBe(false);
    expect(isInScanScope("scripts/scenarios/start-app.ts")).toBe(false);
    expect(isInScanScope(hostListPath)).toBe(false);
    expect(isInScanScope("docs/z3code/spec.md")).toBe(false);
  });

  it("passes on the repository as it is", () => {
    const { entries, problems } = runHostCheck();
    expect(entries.length).toBeGreaterThan(0);
    expect(problems).toEqual([]);
  });
});
