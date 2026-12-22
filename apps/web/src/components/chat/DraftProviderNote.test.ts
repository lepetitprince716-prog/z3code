import {
  ProviderDriverKind,
  ProviderInstanceId,
  type ModelSelection,
  type ServerProvider,
} from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";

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

it("says nothing while the provider in use is the default", () => {
  expect(
    unavailableDefaultProvider({
      providers: [claude],
      defaultSelection: { instanceId: claude.instanceId, model: "any" },
      usedInstanceId: claude.instanceId,
    }),
  ).toBeNull();
});
