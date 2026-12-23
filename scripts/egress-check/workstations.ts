// Pair once over loopback and once over an isolated LAN with no route to the internet.
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as NetService from "@t3tools/shared/Net";
import * as Console from "effect/Console";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import { chromium } from "playwright-core";

import { ScenarioError } from "../scenarios/shell.ts";
import { start } from "../scenarios/start-app.ts";

const workstation = Effect.fn("workstations.start")(function* (host: string) {
  const path = yield* Path.Path;
  const home = yield* (yield* FileSystem.FileSystem).makeTempDirectoryScoped();
  const port = yield* (yield* NetService.NetService).reserveLoopbackPort();
  const bin = path.resolve(yield* HostProcess.WorkingDirectory, "apps/server/dist/bin.mjs");
  const token = yield* Deferred.make<string>();
  const server = yield* start({
    command: yield* HostProcess.ExecutablePath,
    args: [bin, "serve", "--base-dir", home, "--host", host, "--port", String(port)],
    cwd: home,
    env: { PATH: (yield* HostProcess.Environment).PATH, HOME: home, TMPDIR: home },
    onLine: (line) => {
      const value = /^Pairing code:\s*(\S+)/.exec(line)?.[1];
      return value ? Deferred.succeed(token, value).pipe(Effect.asVoid) : Effect.void;
    },
  });
  const exited = server.exitCode.pipe(
    Effect.flatMap(
      (code) => new ScenarioError({ message: `Workstation exited at startup (${code}).` }),
    ),
  );
  const credential = yield* Deferred.await(token).pipe(
    Effect.raceFirst(exited),
    Effect.timeout("30 seconds"),
  );
  const url = new URL(`http://${host}:${port}/pair`);
  url.hash = new URLSearchParams({ token: credential }).toString();
  return url;
});

async function pair(home: URL, peer: URL) {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(home.href);
    await page.waitForURL((url) => !url.pathname.startsWith("/pair"));
    const receive = (workstation: URL) =>
      page
        .waitForEvent("websocket", (socket) => new URL(socket.url()).host === workstation.host)
        .then((socket) => socket.waitForEvent("framereceived"));
    await Promise.all([receive(home), page.goto(new URL("/settings/connections", home).href)]);
    await page.getByRole("button", { name: "Add workstation", exact: true }).first().click();
    const dialog = page.getByRole("dialog", { name: "Add workstation", exact: true });
    await dialog.getByLabel("Pairing link or address").fill(peer.href);
    await dialog.getByLabel("Name on this device").fill("Build machine");
    // A browser session and a task link are independent. The latter is tested by drive.ts.
    await dialog.getByRole("checkbox", { name: /Send tasks from here/ }).uncheck();
    await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url() === new URL("/oauth/token", peer).href &&
          response.request().method() === "POST" &&
          response.ok(),
      ),
      receive(peer),
      dialog.getByRole("button", { name: "Add workstation" }).click(),
    ]);
    await page.getByRole("button", { name: "More actions for Build machine" }).first().waitFor();
  } finally {
    await browser.close();
  }
}

Effect.gen(function* () {
  const home = yield* workstation("127.0.0.1");
  const peer = yield* workstation((yield* HostProcess.Arguments)[2] ?? "127.0.0.1");
  yield* Effect.tryPromise({
    try: () => pair(home, peer),
    catch: (cause) => new ScenarioError({ message: `Could not pair the workstation: ${cause}` }),
  });
  yield* Console.log(
    "Chromium paired over HTTP and received WebSocket data from both workstations.",
  );
}).pipe(Effect.scoped, Effect.provide([NodeServices.layer, NetService.layer]), NodeRuntime.runMain);
