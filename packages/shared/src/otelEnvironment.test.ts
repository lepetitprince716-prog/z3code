import { assert, describe, it } from "@effect/vitest";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";

import * as OtelEnvironment from "./otelEnvironment.ts";

const load = (env: Record<string, string>) =>
  OtelEnvironment.load.pipe(Effect.provide(ConfigProvider.layer(ConfigProvider.fromEnv({ env }))));

const SPEC_OFF =
  "OTEL_SDK_DISABLED is set, so no telemetry is exported, whatever configured it; set Z3CODE_OTEL_SDK_DISABLED=false to export anyway";
const T3_OFF =
  "Z3CODE_OTEL_SDK_DISABLED is set, so no telemetry is exported, whatever configured it";

describe("OtelEnvironment", () => {
  it.effect.each([
    { name: "spec true", env: { OTEL_SDK_DISABLED: "true" }, disabled: true, warnings: [SPEC_OFF] },
    { name: "t3 1", env: { Z3CODE_OTEL_SDK_DISABLED: "1" }, disabled: true, warnings: [T3_OFF] },
    {
      name: "t3 false overrides spec true",
      env: { Z3CODE_OTEL_SDK_DISABLED: "false", OTEL_SDK_DISABLED: "true" },
      disabled: false,
      warnings: [],
    },
  ])("$name", ({ env, disabled, warnings }) =>
    Effect.gen(function* () {
      const resolved = yield* load(env);
      assert.strictEqual(resolved.disabled, disabled);
      assert.deepStrictEqual(resolved.warnings, warnings);
    }),
  );

  it.effect.each([
    {
      name: "a percent-encoded list",
      env: { OTEL_RESOURCE_ATTRIBUTES: "team=core,message=hello%20world" },
      resourceAttributes: { team: "core", message: "hello world" },
      warnings: [],
    },
  ])("resource attributes: $name", ({ env, resourceAttributes, warnings }) =>
    Effect.gen(function* () {
      const resolved = yield* load(env);
      assert.deepStrictEqual(resolved.resourceAttributes, resourceAttributes);
      assert.deepStrictEqual(resolved.warnings, warnings);
    }),
  );

  const saved = "http://settings:4318/v1/logs";
  it.each([
    { name: "a saved endpoint", disabled: false, saved, expected: saved },
    { name: "a blank setting", disabled: false, saved: " ", expected: undefined },
    { name: "export switched off", disabled: true, saved, expected: undefined },
  ])("signal endpoint: $name", ({ disabled, saved, expected }) => {
    assert.strictEqual(
      OtelEnvironment.signalEndpoint({ ...OtelEnvironment.none, disabled }, saved),
      expected,
    );
  });
});
