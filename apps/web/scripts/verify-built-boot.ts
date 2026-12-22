// @effect-diagnostics nodeBuiltinImport:off - plain Node script CI runs against the built client.
// Boots the built web client in headless Chromium and fails if it reaches showBootError.
// Source-level browser tests never run the production chunk graph, where boot breaks hide.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";
import { chromium } from "playwright";
import { appContentSecurityPolicy, inlineScripts } from "@t3tools/shared/contentSecurityPolicy";

const distDir = NodeURL.fileURLToPath(new URL("../dist/", import.meta.url));
const origin = "http://t3-boot.test";
// With no server, the client retries its session for about 15s before it renders.
const timeoutMs = 60_000;

if (!NodeFS.existsSync(NodePath.join(distDir, "index.html"))) {
  console.error(`No web build at ${distDir}. Run the web build first.`);
  process.exit(1);
}

const html = NodeFS.readFileSync(NodePath.join(distDir, "index.html"), "utf8");
for (const file of NodeFS.readdirSync(NodePath.join(distDir, "assets"))) {
  if (!file.endsWith(".css")) continue;
  const css = NodeFS.readFileSync(NodePath.join(distDir, "assets", file), "utf8");
  const [rule] = css.match(/[^{},]*:is\([^{}]*:hover \*\)/) ?? [];
  if (rule) {
    console.error(
      `${file} restyles everything inside a hovered element: ${rule}\nSee "Start and hover invariants" in docs/internals/16_performance-regressions.md for the forms to use.`,
    );
    process.exit(1);
  }
}
const headers = {
  "content-security-policy": appContentSecurityPolicy(
    inlineScripts(html).map((script) => NodeCrypto.hash("sha256", script, "base64")),
    [],
  ),
};
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const errors: string[] = [];
  const violations: string[] = [];
  page.on("pageerror", (error) => errors.push(error.stack ?? error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
    if (/Content Security Policy|^CSP:/i.test(message.text())) violations.push(message.text());
  });
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      console.error(`CSP: ${event.effectiveDirective} blocked ${event.blockedURI}`);
    });
  });

  // Serve dist with an SPA fallback; the client has no server here, so other requests fail fast.
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) {
      violations.push(`External request to ${url.origin}`);
      return route.abort();
    }
    const file = NodePath.join(distDir, decodeURIComponent(url.pathname));
    const isAsset =
      file.startsWith(distDir) && NodeFS.statSync(file, { throwIfNoEntry: false })?.isFile();
    if (isAsset) return route.fulfill({ path: file, headers });
    if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/.well-known/")) {
      return route.fulfill({ status: 503, headers });
    }
    return route.fulfill({ body: html, contentType: "text/html", headers });
  });

  await page.goto(`${origin}/`);
  // React replaces the static #boot-shell splash when it mounts; showBootError fills it instead.
  const settled = await page.waitForSelector("#root > :not(#boot-shell), #boot-error-reload", {
    timeout: timeoutMs,
  });

  if (violations.length > 0) throw new Error(violations.join("\n"));
  if (await settled.evaluate((node) => node.id === "boot-error-reload")) {
    console.error("The built web client failed to boot:");
    for (const error of errors) console.error(error);
    process.exitCode = 1;
  } else {
    if ((await page.evaluate(() => Error.stackTraceLimit)) === 0) {
      throw new Error("Errors have no stack traces after the app started.");
    }
    console.log("The built web client booted and mounted React.");
  }

  const probe = await browser.newPage();
  await probe.route("**/*", (route) =>
    route.request().isNavigationRequest()
      ? route.fulfill({ body: "<!doctype html><body></body>", contentType: "text/html", headers })
      : route.abort(),
  );
  await probe.goto(origin);
  await probe.evaluate(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      document.body.append(event.effectiveDirective + " ");
    });
    const image = new Image();
    image.src = "https://example.invalid/x.png";
    document.body.append(image);
    void fetch(image.src).catch(() => {});
  });
  await probe.waitForFunction(
    () => {
      const blocked = document.body.textContent;
      return blocked.includes("img-src") && blocked.includes("connect-src");
    },
    undefined,
    { timeout: 5_000 },
  );
  console.log("The build policy blocked a third-party image and a cross-origin fetch.");
} finally {
  await browser.close();
}
