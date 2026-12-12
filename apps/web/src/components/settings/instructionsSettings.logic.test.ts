import type {
  ConfigInventoryItem,
  InstructionFile,
  InstructionsOverview,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  copyState,
  inventoryRows,
  lineDiff,
  saveTargets,
  type WorkstationRead,
} from "./instructionsSettings.logic";

const file = (overrides: Partial<InstructionFile> = {}): InstructionFile => ({
  id: "home/.codex/AGENTS.md",
  path: "~/.codex/AGENTS.md",
  scope: "user",
  exists: true,
  bytes: 10,
  hash: "aaa",
  editable: true,
  previous: false,
  styleBlock: false,
  tools: [],
  ...overrides,
});

const notCreated = (): InstructionFile => {
  const { bytes: _bytes, hash: _hash, ...rest } = file();
  return { ...rest, exists: false };
};

const ready = (...files: ReadonlyArray<InstructionFile>): WorkstationRead => ({
  kind: "ready",
  value: { files, tools: [], leaks: [] } satisfies InstructionsOverview,
});

describe("copyState", () => {
  it.each([
    ["the same hash", ready(file()), "same"],
    ["another hash", ready(file({ hash: "bbb" })), "different"],
    ["a listed file not created there", ready(notCreated()), "missing"],
    ["no tool there that reads it", ready(file({ id: "home/.claude/CLAUDE.md" })), "not-read"],
    ["an offline workstation", { kind: "offline" } as const, "offline"],
    ["a session without the permission there", { kind: "no-permission" } as const, "no-permission"],
  ])("reports %s", (_name, read, kind) => {
    expect(copyState(file(), read).kind).toBe(kind);
  });

  it("treats a file missing on both workstations as the same", () => {
    const local = notCreated();
    expect(copyState(local, ready(local)).kind).toBe("same");
  });
});

describe("saveTargets", () => {
  it("writes only to matching or missing copies, guarded by the hash read there", () => {
    expect(
      saveTargets(file(), [
        { environmentId: "same", read: ready(file()) },
        { environmentId: "different", read: ready(file({ hash: "bbb" })) },
        { environmentId: "new", read: ready(notCreated()) },
        { environmentId: "outside", read: ready(file({ editable: false })) },
        { environmentId: "no-tool", read: ready() },
        { environmentId: "offline", read: { kind: "offline" } },
      ]),
    ).toEqual([
      { environmentId: "same", expectedHash: "aaa" },
      { environmentId: "new", expectedHash: null },
    ]);
  });

  it("never sends a project file to another workstation", () => {
    const projectFile = file({ id: "project/AGENTS.md", scope: "project" });
    expect(saveTargets(projectFile, [{ environmentId: "b", read: ready(projectFile) }])).toEqual(
      [],
    );
  });
});

describe("inventoryRows", () => {
  const item = (name: string, hash: string): ConfigInventoryItem => ({
    kind: "skill",
    name,
    location: `~/.claude/skills/${name}`,
    tools: ["Claude"],
    hash,
  });

  it("compares each item by name, location and hash, and adds items only others have", () => {
    const rows = inventoryRows({ items: [item("review", "a"), item("deploy", "b")] }, [
      {
        environmentId: "b",
        read: { kind: "ready", value: { items: [item("review", "a"), item("notes", "c")] } },
      },
      { environmentId: "c", read: { kind: "ready", value: { items: [item("review", "z")] } } },
      { environmentId: "d", read: { kind: "offline" } },
    ]);
    expect(
      rows.map((row) => [row.item.name, row.here, row.copies.map((copy) => copy.state)]),
    ).toEqual([
      ["review", true, ["same", "different", "offline"]],
      ["deploy", true, ["missing", "missing", "offline"]],
      ["notes", false, ["present", "missing", "offline"]],
    ]);
  });

  it("treats the same name in another folder as another item", () => {
    const moved = { ...item("review", "a"), location: "~/.codex/skills/review" };
    const rows = inventoryRows({ items: [item("review", "a")] }, [
      { environmentId: "b", read: { kind: "ready", value: { items: [moved] } } },
    ]);
    expect(rows.map((row) => [row.item.location, row.copies[0]?.state])).toEqual([
      ["~/.claude/skills/review", "missing"],
      ["~/.codex/skills/review", "present"],
    ]);
  });
});

describe("lineDiff", () => {
  const shown = (before: string, after: string) =>
    lineDiff(before, after).map(({ kind, text }) => ({ kind, text }));

  it("shows changed lines with their context and marks skipped lines", () => {
    const before = [
      "one",
      "two",
      "three",
      "four",
      "five",
      "six",
      "seven",
      "eight",
      "nine",
      "",
    ].join("\n");
    const after = before.replace("eight", "EIGHT");
    expect(shown(before, after)).toEqual([
      { kind: "gap", text: "" },
      { kind: "same", text: "four" },
      { kind: "same", text: "five" },
      { kind: "same", text: "six" },
      { kind: "same", text: "seven" },
      { kind: "removed", text: "eight" },
      { kind: "added", text: "EIGHT" },
      { kind: "same", text: "nine" },
    ]);
  });

  it("marks lines skipped after the last change", () => {
    const before = ["a", "b", "c", "d", "e", "f", ""].join("\n");
    expect(shown(before, before.replace("a", "A"))).toEqual([
      { kind: "removed", text: "a" },
      { kind: "added", text: "A" },
      { kind: "same", text: "b" },
      { kind: "same", text: "c" },
      { kind: "same", text: "d" },
      { kind: "same", text: "e" },
      { kind: "gap", text: "" },
    ]);
  });

  it("shows a whole new file as added", () => {
    expect(shown("", "hello\n")).toEqual([{ kind: "added", text: "hello" }]);
  });

  it("keys every line uniquely", () => {
    const before = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l", ""].join("\n");
    const keys = lineDiff(before, before.replace("b", "B").replace("k", "K")).map(
      (line) => line.key,
    );
    expect(new Set(keys).size).toBe(keys.length);
  });
});
