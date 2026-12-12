#!/usr/bin/env node
// Replay the recipient's turn through the real ACP adapter, checkpoint and MCP bridge.
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { runAgent } from "./dev-replay-agent.ts";

class ReplayError extends Schema.TaggedError<ReplayError>()("ReplayError", {
  message: Schema.String,
}) {}

const decodePrompt = Schema.decodeUnknownEffect(
  Schema.Array(Schema.Struct({ text: Schema.optional(Schema.String) })),
);
const encodeUpdate = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));
const decodeReply = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Schema.Struct({ isError: Schema.optional(Schema.Boolean) })),
);

const returnResult = Effect.fn("workstationReplay.returnResult")(function* (
  cwd: string,
  prompt: unknown,
) {
  const content = (yield* decodePrompt(prompt)).map((part) => part.text ?? "").join("\n");
  const cardId = content.match(/Workstation dispatch ([\w-]+)\. Keep your style\./)?.[1];
  const env = yield* HostProcess.Environment;
  const bin = env.Z3CODE_ACP_MCP_ENTRYPOINT;
  if (!cardId || !content.includes("Goal: Check thin mode") || !bin) {
    return yield* new ReplayError({
      message: "Expected a workstation dispatch and an MCP bridge.",
    });
  }
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  if ((yield* fs.readFileString(path.join(cwd, "README.md"))) !== "Egress check\n") {
    return yield* new ReplayError({ message: "Expected the test project." });
  }
  yield* fs.writeFileString(path.join(cwd, "untracked.data"), `Local only: ${cardId}\n`, {
    flag: "wx",
  });
  yield* fs.writeFileString(path.join(cwd, "README.md"), `Checked ${cardId}\n`);
  const args = yield* encodeUpdate({
    cardId,
    revision: 1,
    status: "returned",
    note: `Checked ${cardId}`,
  });
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const result = yield* spawner.string(
    ChildProcess.make(yield* HostProcess.ExecutablePath, [
      bin,
      "acp-mcp-call",
      "handoff_update",
      args,
    ]),
  );
  if ((yield* decodeReply(result)).isError) {
    return yield* new ReplayError({ message: "The workstation refused the handoff update." });
  }
});

if (import.meta.main) {
  runAgent((cwd, prompt) =>
    Effect.runPromise(returnResult(cwd, prompt).pipe(Effect.provide(NodeServices.layer))),
  );
}
