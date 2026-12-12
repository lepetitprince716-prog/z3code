import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts";
import { writeFakeCli } from "@t3tools/provider-testing/fakeCli";
import { expect } from "e2e";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import { T3_HOME } from "../e2e.config.ts";
import { rpcClient, runPromise, test, WEB } from "./t3.ts";

const peer = `
import { appendFileSync, readFileSync } from "node:fs";
const log = process.env.VERSION_CALLS;
appendFileSync(log, JSON.stringify(process.argv.slice(2)) + "\\n");
const count = readFileSync(log, "utf8").trim().split("\\n").length;
console.log("codex-cli 0.156." + count);
`;

test(
  "Codex stays idle until provider settings open and refresh checks it again",
  WEB,
  async ({ t3, app, screen }) => {
    await t3.project("demo");
    const instanceId = ProviderInstanceId.make("codex-version-demo");
    const log = await runPromise(
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const log = path.join(T3_HOME, "version-calls.txt");
        const binaryPath = writeFakeCli({
          directory: path.join(T3_HOME, "bin"),
          name: "codex-version-demo",
          source: peer,
          env: { VERSION_CALLS: log },
        });
        const client = yield* rpcClient(T3_HOME, app.baseUrl ?? "");
        yield* client["server.updateSettings"]({
          patch: {},
          providerInstanceMutation: {
            operation: "upsert",
            instanceId,
            instance: {
              driver: ProviderDriverKind.make("codex"),
              displayName: "Demo Codex",
              enabled: true,
              config: { setupMode: "existing", binaryPath },
            },
          },
        });
        return log;
      }).pipe(Effect.scoped),
    );

    try {
      const calls = () =>
        runPromise(
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            return (yield* fs.exists(log))
              ? (yield* fs.readFileString(log)).trim().split("\n")
              : [];
          }),
        );
      await t3.open("/settings/general");
      expect(await calls()).toEqual([]);
      await t3.open(`/settings/providers?instanceId=${instanceId}`);
      await expect(screen.getByText("v0.156.1", { exact: true }).first()).toBeVisible();
      await screen
        .getByRole("button", { name: /Refresh provider status/ })
        .first()
        .click();
      await expect(screen.getByText("v0.156.2", { exact: true }).first()).toBeVisible();
      expect(await calls()).toEqual(['["--version"]', '["--version"]']);
      await app.screenshot("codex-provider-status-refreshed");
    } finally {
      await runPromise(
        Effect.gen(function* () {
          const client = yield* rpcClient(T3_HOME, app.baseUrl ?? "");
          yield* client["server.updateSettings"]({
            patch: {},
            providerInstanceMutation: { operation: "remove", instanceId },
          });
        }).pipe(Effect.scoped),
      );
    }
  },
);
