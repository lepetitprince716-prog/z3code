import {
  ProviderDriverKind,
  ProviderInstanceId,
  type ModelSelection,
  type ServerProvider,
} from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";

import { isProviderUnusable } from "../../providerInstances";
import { unavailableDefaultProvider } from "./DraftProviderNote";

const provider = (id: string, overrides: Partial<ServerProvider> = {}): ServerProvider => ({
  instanceId: ProviderInstanceId.make(id),
  driver: ProviderDriverKind.make(id),
  enabled: true,
  installed: true,
  version: null,
  status: "ready",
  auth: { status: "authenticated" },
  checkedAt: "2026-01-01T00:00:00.000Z",
  models: [],
  slashCommands: [],
  skills: [],
  ...overrides,
});
const claude = provider("claudeAgent");
const chosen: ModelSelection = { instanceId: ProviderInstanceId.make("codex"), model: "any" };
const missing = (codex: ServerProvider, defaultSelection: ModelSelection | null) =>
  unavailableDefaultProvider({
    providers: [codex, claude],
    defaultSelection,
    usedInstanceId: claude.instanceId,
  })?.instanceId ?? null;

it("names the provider a new thread falls back from", () => {
  const notInstalled = provider("codex", { installed: false, status: "warning" });
  const broken = provider("codex", { status: "error" });

  expect(missing(notInstalled, chosen)).toBe("codex");
  expect(missing(broken, chosen)).toBe("codex");
  expect(missing(broken, null)).toBe("codex");
  // Nobody asked for a CLI that is not there, and a check still running is no answer yet.
  expect(missing(notInstalled, null)).toBeNull();
  expect(missing({ ...broken, awaitingFirstCheck: true }, chosen)).toBeNull();
  expect(missing(provider("codex"), chosen)).toBeNull();
});

it("names the agent used last when the thread cannot start on it", () => {
  const broken = provider("codex", { status: "error" });
  const note = (codex: ServerProvider, usedInstanceId: ServerProvider["instanceId"]) =>
    unavailableDefaultProvider({
      providers: [claude, codex],
      requestedInstanceId: codex.instanceId,
      defaultSelection: { instanceId: claude.instanceId, model: "any" },
      usedInstanceId,
    })?.instanceId ?? null;

  expect(note(broken, claude.instanceId)).toBe("codex");
  expect(note(broken, broken.instanceId)).toBeNull();
  expect(note(provider("codex"), claude.instanceId)).toBeNull();
});

it("tells a provider that failed its check from one still being checked", () => {
  const notInstalled = provider("codex", { installed: false, status: "warning" });
  expect(isProviderUnusable(notInstalled)).toBe(true);
  expect(isProviderUnusable(provider("codex", { status: "error" }))).toBe(true);
  expect(isProviderUnusable(provider("codex", { auth: { status: "unauthenticated" } }))).toBe(true);
  expect(isProviderUnusable({ ...notInstalled, awaitingFirstCheck: true })).toBe(false);
  expect(isProviderUnusable({ ...notInstalled, auth: { status: "unknown" } })).toBe(false);
  // A check that could not finish is not a failure.
  expect(isProviderUnusable(provider("codex", { status: "warning" }))).toBe(false);
  expect(isProviderUnusable(claude)).toBe(false);
});

it("says nothing while the provider in use is the default", () => {
  expect(
    unavailableDefaultProvider({
      providers: [claude],
      defaultSelection: { instanceId: claude.instanceId, model: "any" },
      usedInstanceId: claude.instanceId,
    }),
  ).toBeNull();
});
