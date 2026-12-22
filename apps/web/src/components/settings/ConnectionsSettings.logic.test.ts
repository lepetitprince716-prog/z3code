import { describe, expect, it } from "vite-plus/test";
import {
  clientSessionStatus,
  isServerNetworkAccessible,
  resolveCurrentOriginPairingUrl,
  togglePairingScopeSelection,
} from "./ConnectionsSettings.logic";

describe("clientSessionStatus", () => {
  const lastConnectedAt = "2026-12-22T09:00:00.000Z";
  const at = (seconds: number) => Date.parse(lastConnectedAt) + seconds * 1000;
  it.each([
    { connected: true, seconds: 2, expected: "Connected just now" },
    { connected: true, seconds: 26, expected: "Connected for 26s" },
    { connected: false, seconds: 3 * 3600, expected: "Last connected 3h ago" },
  ])("reads $expected", ({ connected, seconds, expected }) => {
    expect(clientSessionStatus({ current: false, connected, lastConnectedAt }, at(seconds))).toBe(
      expected,
    );
  });
});

describe("togglePairingScopeSelection", () => {
  it.each([
    {
      label: "adds terminal:read when terminal:operate is selected",
      current: ["orchestration:read"],
      scope: "terminal:operate",
      checked: true,
      expected: ["orchestration:read", "terminal:operate", "terminal:read"],
    },
    {
      label: "drops terminal:operate when terminal:read is cleared",
      current: ["terminal:read", "terminal:operate", "access:read"],
      scope: "terminal:read",
      checked: false,
      expected: ["access:read"],
    },
    {
      label: "toggles unrelated scopes on their own",
      current: ["terminal:read"],
      scope: "filesystem:read",
      checked: true,
      expected: ["terminal:read", "filesystem:read"],
    },
  ] as const)("$label", ({ current, scope, checked, expected }) => {
    expect(togglePairingScopeSelection(current, scope, checked)).toEqual(expected);
  });
});

describe("resolveCurrentOriginPairingUrl", () => {
  it.each([
    ["z3code://app/settings/connections", null],
    ["http://127.0.0.1:3774/settings", null],
    ["https://host.example.ts.net/settings", "https://host.example.ts.net/pair#token=abc"],
  ])("from %s", (href, expected) => {
    expect(resolveCurrentOriginPairingUrl("abc", href)).toBe(expected);
  });
});

describe("isServerNetworkAccessible", () => {
  it.each([
    { authPolicy: "remote-reachable", expected: true },
    { authPolicy: "loopback-browser", expected: false },
  ] as const)("$authPolicy exposes a network listener: $expected", ({ authPolicy, expected }) => {
    expect(isServerNetworkAccessible(authPolicy)).toBe(expected);
  });
});
