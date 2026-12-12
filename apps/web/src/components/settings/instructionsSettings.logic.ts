import { parseDiffFromFile } from "@pierre/diffs";
import {
  type ConfigInventory,
  type ConfigInventoryItem,
  INSTRUCTION_STYLE_BLOCK_END,
  INSTRUCTION_STYLE_BLOCK_START,
  type InstructionFile,
  type InstructionsOverview,
  type InstructionTool,
  type ProviderInstanceId,
} from "@t3tools/contracts";

/** Files two or more tools read, or would read once created. */
export function sharedFiles(overview: InstructionsOverview): ReadonlyArray<InstructionFile> {
  return overview.files.filter((file) => file.tools.length >= 2);
}

/** Files only this tool reads, its style file included, in the order the tool loads them. */
export function toolFiles(
  overview: InstructionsOverview,
  tool: InstructionTool,
): ReadonlyArray<InstructionFile> {
  const order = new Map(tool.loads.map((load, index) => [load.fileId, index]));
  return overview.files
    .filter((file) => file.tools.length === 1 && file.tools[0]?.instanceId === tool.instanceId)
    .toSorted(
      (left, right) =>
        (order.get(left.id) ?? Number.MAX_SAFE_INTEGER) -
        (order.get(right.id) ?? Number.MAX_SAFE_INTEGER),
    );
}

/** A style block in a file other than one tool's own user-level file. */
export function misplacedStyleBlocks(
  overview: InstructionsOverview,
): ReadonlyArray<InstructionFile> {
  return overview.files.filter(
    (file) => file.styleBlock && (file.scope !== "user" || file.tools.length > 1),
  );
}

/** Tools that can include the file through their own mechanism and do not read it yet. */
export function shareCandidates(
  overview: InstructionsOverview,
  file: InstructionFile,
): ReadonlyArray<InstructionTool> {
  if (!file.exists) return [];
  if (file.scope !== "user" && overview.projectRoot === undefined) return [];
  return overview.tools.filter(
    (tool) =>
      tool.include !== "none" && !file.tools.some((use) => use.instanceId === tool.instanceId),
  );
}

export function toolName(overview: InstructionsOverview, instanceId: ProviderInstanceId): string {
  return overview.tools.find((tool) => tool.instanceId === instanceId)?.name ?? instanceId;
}

/** The text with an empty style block appended, unless it already has one. */
export function withStyleBlock(text: string): string {
  if (text.includes(INSTRUCTION_STYLE_BLOCK_START)) return text;
  const separator =
    text.length === 0 || text.endsWith("\n\n") ? "" : text.endsWith("\n") ? "\n" : "\n\n";
  return `${text}${separator}${INSTRUCTION_STYLE_BLOCK_START}\n\n${INSTRUCTION_STYLE_BLOCK_END}\n`;
}

/** What the page could learn from another workstation. */
export type PeerRead<A> =
  | { readonly kind: "offline" | "no-permission" | "reading" | "failed" }
  | { readonly kind: "ready"; readonly value: A };

export type WorkstationRead = PeerRead<InstructionsOverview>;

export type CopyState =
  | { readonly kind: "same" | "not-read" | "offline" | "no-permission" | "reading" | "failed" }
  | { readonly kind: "different" | "missing"; readonly copy: InstructionFile };

/**
 * The copy of a user-level file on another workstation, by content hash. A workstation that does
 * not list the file has no tool that reads it.
 */
export function copyState(file: InstructionFile, read: WorkstationRead): CopyState {
  if (read.kind !== "ready") return { kind: read.kind };
  const copy = read.value.files.find((candidate) => candidate.id === file.id);
  if (copy === undefined) return { kind: "not-read" };
  if (!copy.exists) return file.exists ? { kind: "missing", copy } : { kind: "same" };
  return copy.hash === file.hash ? { kind: "same" } : { kind: "different", copy };
}

/**
 * Where a save of this file also goes: copies that matched this one or were missing, each
 * guarded by its hash as last read. A copy that already differed waits for Update, which shows
 * the difference first.
 */
export function saveTargets<Id>(
  file: InstructionFile,
  reads: ReadonlyArray<{ readonly environmentId: Id; readonly read: WorkstationRead }>,
): ReadonlyArray<{ readonly environmentId: Id; readonly expectedHash: string | null }> {
  if (file.scope !== "user") return [];
  return reads.flatMap(({ environmentId, read }) => {
    if (read.kind !== "ready") return [];
    const copy = read.value.files.find((candidate) => candidate.id === file.id);
    if (copy === undefined || !copy.editable) return [];
    if (!copy.exists) return [{ environmentId, expectedHash: null }];
    return copy.hash === file.hash ? [{ environmentId, expectedHash: copy.hash ?? null }] : [];
  });
}

export type InventoryCopy =
  | "same"
  | "different"
  | "missing"
  | "present"
  | "offline"
  | "no-permission"
  | "reading"
  | "failed";

export interface InventoryRow<Id> {
  readonly key: string;
  readonly item: ConfigInventoryItem;
  /** False for an item only other workstations have. */
  readonly here: boolean;
  readonly copies: ReadonlyArray<{ readonly environmentId: Id; readonly state: InventoryCopy }>;
}

const inventoryKey = ({ kind, name, location }: ConfigInventoryItem) =>
  [kind, name, location].join("\n");

/**
 * This workstation's skills and MCP servers, then those only others have, each compared by name,
 * location and hash.
 */
export function inventoryRows<Id>(
  local: ConfigInventory,
  peers: ReadonlyArray<{ readonly environmentId: Id; readonly read: PeerRead<ConfigInventory> }>,
): ReadonlyArray<InventoryRow<Id>> {
  const peerItems = peers.map(({ read }) =>
    read.kind === "ready"
      ? new Map(read.value.items.map((item) => [inventoryKey(item), item]))
      : undefined,
  );
  const rows = new Map<string, { item: ConfigInventoryItem; here: boolean }>(
    local.items.map((item) => [inventoryKey(item), { item, here: true }]),
  );
  for (const items of peerItems) {
    for (const [key, item] of items ?? []) {
      if (!rows.has(key)) rows.set(key, { item, here: false });
    }
  }
  return [...rows].map(([key, { item, here }]) => ({
    key,
    item,
    here,
    copies: peers.map(({ environmentId, read }, index) => {
      if (read.kind !== "ready") return { environmentId, state: read.kind };
      const copy = peerItems[index]?.get(key);
      const state: InventoryCopy =
        copy === undefined
          ? "missing"
          : !here
            ? "present"
            : copy.hash === item.hash
              ? "same"
              : "different";
      return { environmentId, state };
    }),
  }));
}

export interface DiffLine {
  readonly kind: "same" | "removed" | "added" | "gap";
  readonly text: string;
  /** Unique within one diff, from the line's number on its side. */
  readonly key: string;
}

/** A line diff with four lines of context, for asking before an overwrite. */
export function lineDiff(before: string, after: string): ReadonlyArray<DiffLine> {
  const diff = parseDiffFromFile(
    { name: "before", contents: before },
    { name: "after", contents: after },
  );
  const lines: Array<DiffLine> = [];
  const push = (kind: DiffLine["kind"], key: string, text = "") =>
    lines.push({ kind, key, text: text.replace(/\r?\n$/, "") });
  const pushRange = (
    kind: DiffLine["kind"],
    side: ReadonlyArray<string>,
    from: number,
    count: number,
  ) => {
    for (let index = from; index < from + count; index += 1)
      push(kind, `${kind}:${index}`, side[index]);
  };
  for (const [hunkIndex, hunk] of diff.hunks.entries()) {
    if (hunk.collapsedBefore > 0) push("gap", `gap:${hunkIndex}`);
    for (const part of hunk.hunkContent) {
      if (part.type === "context") {
        pushRange("same", diff.additionLines, part.additionLineIndex, part.lines);
        continue;
      }
      pushRange("removed", diff.deletionLines, part.deletionLineIndex, part.deletions);
      pushRange("added", diff.additionLines, part.additionLineIndex, part.additions);
    }
  }
  const last = diff.hunks.at(-1);
  if (
    last !== undefined &&
    last.additionStart - 1 + last.additionCount < diff.additionLines.length
  ) {
    push("gap", "gap:end");
  }
  return lines;
}

export function formatBytes(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
}
