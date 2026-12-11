#!/usr/bin/env node
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import { Argument, Command } from "effect/cli";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

const priceKey =
  /^(?:input_cost_per_token|output_cost_per_token|cache_read_input_token_cost|cache_creation_input_token_cost(?:_above_1hr)?)(?:_above_\d+k_tokens)?(?:_priority|_ultrafast)?$/;

const decodeModels = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.Record(Schema.String, Schema.Unknown))),
);
const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

export const generateModelRates = Effect.fn("generateModelRates")(function* (checkout: string) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const git = (args: string[]) => spawner.string(ChildProcess.make("git", args, { cwd: checkout }));
  const commit = (yield* git(["rev-parse", "HEAD"])).trim();
  const date = (yield* git(["show", "-s", "--format=%cs", commit])).trim();
  const models = yield* decodeModels(
    yield* git(["show", `${commit}:model_prices_and_context_window.json`]),
  );
  const rows: string[] = [];
  for (const name of Object.keys(models).sort()) {
    const model = models[name]!;
    if (
      !Number.isFinite(model["input_cost_per_token"]) ||
      !Number.isFinite(model["output_cost_per_token"])
    ) {
      continue;
    }
    if (name.split("/").some((part) => part.startsWith("~"))) {
      yield* Console.log(`Excluded: ${name}`);
      continue;
    }
    const fields: string[] = [];
    for (const key of Object.keys(model).sort()) {
      const value = model[key];
      if (priceKey.test(key)) {
        const rate =
          typeof value === "number" && Number.isFinite(value) && value !== 0
            ? value.toExponential()
            : yield* encodeJson(value);
        fields.push(`${yield* encodeJson(key)}:${rate}`);
      } else if (
        key === "provider_specific_entry" &&
        typeof value === "object" &&
        value !== null &&
        "fast" in value
      ) {
        fields.push(`"provider_specific_entry":${yield* encodeJson({ fast: value.fast })}`);
      }
    }
    rows.push(`    ${yield* encodeJson(name)}: {${fields.join(",")}}`);
  }
  yield* fs.writeFileString(
    path.join(import.meta.dirname, "../src/usage/model-rates.json"),
    `{\n  "commit": ${yield* encodeJson(commit)},\n  "date": ${yield* encodeJson(date)},\n  "models": {\n${rows.join(",\n")}\n  }\n}\n`,
  );
  yield* Console.log(`Wrote ${rows.length} model rates from ${commit} (${date})`);
});

const command = Command.make(
  "generate-model-rates",
  { checkout: Argument.String("checkout") },
  ({ checkout }) => generateModelRates(checkout),
);

if (import.meta.main) {
  Command.run(command, { version: "0.0.0" }).pipe(
    Effect.provide(NodeServices.layer),
    NodeRuntime.runMain,
  );
}
