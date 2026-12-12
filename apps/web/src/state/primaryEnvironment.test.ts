import { isClientHostEnvironment } from "./clientHostEnvironment";
import {
  PrimaryConnectionTarget,
  BearerConnectionTarget,
} from "@t3tools/client-runtime/connection";
import { EnvironmentId } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";

const PRIMARY = EnvironmentId.make("primary");
const REMOTE = EnvironmentId.make("remote");

it("recognizes direct browser loopback, excluding remote primaries", () => {
  const target = (httpBaseUrl: string) =>
    new PrimaryConnectionTarget({
      environmentId: PRIMARY,
      label: "Local",
      httpBaseUrl,
      wsBaseUrl: "ws://localhost/ws",
    });
  expect(isClientHostEnvironment(target("https://remote.example"))).toBe(false);
  expect(isClientHostEnvironment(target("http://localhost:3000"))).toBe(true);
  expect(isClientHostEnvironment(target("https://work.localhost"))).toBe(true);
  expect(isClientHostEnvironment(target("https://work.localhost.example"))).toBe(false);
  expect(isClientHostEnvironment(target("http://127.0.0.1:3000"))).toBe(true);
  expect(isClientHostEnvironment(null)).toBe(false);
  for (const target of [
    new BearerConnectionTarget({
      environmentId: REMOTE,
      label: "Remote",
      connectionId: "direct-1",
    }),
  ]) {
    expect(isClientHostEnvironment(target)).toBe(false);
  }
});
