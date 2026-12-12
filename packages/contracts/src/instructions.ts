import * as Schema from "effect/Schema";

import { ProjectId, TrimmedNonEmptyString } from "./baseSchemas.ts";
import { ProviderDriverKind, ProviderInstanceId } from "./providerInstance.ts";

/**
 * A place where a tool reads instructions, named the same on every workstation:
 * `tool/<instance>/<name>`, `project/<name>` or `parent/<levels>/<name>`.
 * The server only acts on ids it listed itself, so a client cannot name any other path.
 */
export const InstructionFileId = TrimmedNonEmptyString.check(Schema.isMaxLength(512));
export type InstructionFileId = typeof InstructionFileId.Type;

export const InstructionFileScope = Schema.Literals(["user", "project", "parent"]);
export type InstructionFileScope = typeof InstructionFileScope.Type;

/** How a file reaches a tool: its own name, another tool's name it falls back to, an import, or its style. */
export const InstructionLoadVia = Schema.Literals(["direct", "fallback", "import", "style"]);
export type InstructionLoadVia = typeof InstructionLoadVia.Type;

/** `confirmed` rules are backed by a recorded CLI report or the SDK's own types; `assumed` ones are not. */
export const InstructionRuleBasis = Schema.Literals(["confirmed", "assumed"]);
export type InstructionRuleBasis = typeof InstructionRuleBasis.Type;

export const InstructionFileUse = Schema.Struct({
  instanceId: ProviderInstanceId,
  via: InstructionLoadVia,
});
export type InstructionFileUse = typeof InstructionFileUse.Type;

export const InstructionFile = Schema.Struct({
  id: InstructionFileId,
  /** Shown to the user; the home folder is written as `~`. */
  path: Schema.String,
  scope: InstructionFileScope,
  exists: Schema.Boolean,
  bytes: Schema.optionalKey(Schema.Int),
  /** SHA-256 of the contents, hex. */
  hash: Schema.optionalKey(Schema.String),
  /** False where the file resolves outside the locations the loading rules name. */
  editable: Schema.Boolean,
  /** z3code kept the version it last overwrote, so the save can be undone. */
  previous: Schema.Boolean,
  /** Holds a z3code style block. */
  styleBlock: Schema.Boolean,
  /** The tools that read the file, or would read it once it is created. */
  tools: Schema.Array(InstructionFileUse),
});
export type InstructionFile = typeof InstructionFile.Type;

/** One file as a tool receives it, in load order, imports expanded in place. */
export const InstructionLoad = Schema.Struct({
  /** Set when the file is one of the listed files. */
  fileId: Schema.optionalKey(InstructionFileId),
  path: Schema.String,
  bytes: Schema.Int,
  via: InstructionLoadVia,
  /** Import depth; 0 for a file the tool finds itself. */
  depth: Schema.Int,
  basis: InstructionRuleBasis,
});
export type InstructionLoad = typeof InstructionLoad.Type;

/** How a tool can pull in another file: an import line, a configuration entry, or not at all. */
export const InstructionInclude = Schema.Literals(["import-line", "config-entry", "none"]);
export type InstructionInclude = typeof InstructionInclude.Type;

export const InstructionStyle = Schema.Union([
  /** Claude Code's output styles; `fileId` is absent for a built-in style or no style. */
  Schema.Struct({
    kind: Schema.Literal("output-style"),
    name: Schema.optionalKey(Schema.String),
    fileId: Schema.optionalKey(InstructionFileId),
  }),
  /** A marked block in the tool's own user-level file. */
  Schema.Struct({ kind: Schema.Literal("block"), fileId: InstructionFileId }),
  /** The tool keeps user-level instructions in its own app settings, not in a file. */
  Schema.Struct({ kind: Schema.Literal("app-settings") }),
  Schema.Struct({ kind: Schema.Literal("unknown") }),
]);
export type InstructionStyle = typeof InstructionStyle.Type;

export const InstructionTool = Schema.Struct({
  instanceId: ProviderInstanceId,
  driver: ProviderDriverKind,
  name: Schema.String,
  loads: Schema.Array(InstructionLoad),
  /** The last session reported the same instruction paths in the same order. */
  matchesLastSession: Schema.optionalKey(Schema.Boolean),
  /** Present only when the CLI reported different paths or a different load order. */
  lastSessionFiles: Schema.optionalKey(Schema.Array(Schema.String)),
  totalBytes: Schema.Int,
  include: InstructionInclude,
  style: InstructionStyle,
  /** The recorded report or SDK version that confirmed rules were checked against, in English. */
  checkedAgainst: Schema.optionalKey(Schema.String),
  /** The tool loads project files only in folders it trusts. */
  trustedFoldersOnly: Schema.optionalKey(Schema.Boolean),
});
export type InstructionTool = typeof InstructionTool.Type;

/** One tool's style text found in what another tool receives. */
export const InstructionStyleLeak = Schema.Struct({
  from: ProviderInstanceId,
  reaches: Schema.Array(ProviderInstanceId),
  /** Identifies the style text, so an intended share stays accepted until the text changes. */
  hash: Schema.String,
  accepted: Schema.Boolean,
});
export type InstructionStyleLeak = typeof InstructionStyleLeak.Type;

export const InstructionsOverview = Schema.Struct({
  projectRoot: Schema.optionalKey(Schema.String),
  files: Schema.Array(InstructionFile),
  tools: Schema.Array(InstructionTool),
  leaks: Schema.Array(InstructionStyleLeak),
});
export type InstructionsOverview = typeof InstructionsOverview.Type;

export const InstructionsListInput = Schema.Struct({
  projectId: Schema.optionalKey(ProjectId),
});
export type InstructionsListInput = typeof InstructionsListInput.Type;

export const InstructionsFileInput = Schema.Struct({
  projectId: Schema.optionalKey(ProjectId),
  fileId: InstructionFileId,
});
export type InstructionsFileInput = typeof InstructionsFileInput.Type;

export const InstructionsFileContents = Schema.Struct({
  content: Schema.String,
  hash: Schema.String,
});
export type InstructionsFileContents = typeof InstructionsFileContents.Type;

export const INSTRUCTION_FILE_MAX_BYTES = 512 * 1024;

/** Marks a tool's style inside its own user-level file, where the tool has no style mechanism. */
export const INSTRUCTION_STYLE_BLOCK_START = "<!-- z3code:style -->";
export const INSTRUCTION_STYLE_BLOCK_END = "<!-- /z3code:style -->";

export const InstructionsWriteInput = Schema.Struct({
  projectId: Schema.optionalKey(ProjectId),
  fileId: InstructionFileId,
  content: Schema.String.check(Schema.isMaxLength(INSTRUCTION_FILE_MAX_BYTES)),
  /** The hash the editor read; null to create a file that does not exist yet. */
  expectedHash: Schema.NullOr(Schema.String),
});
export type InstructionsWriteInput = typeof InstructionsWriteInput.Type;

export const InstructionsUndoInput = Schema.Struct({
  projectId: Schema.optionalKey(ProjectId),
  fileId: InstructionFileId,
  expectedHash: Schema.String,
});
export type InstructionsUndoInput = typeof InstructionsUndoInput.Type;

export const InstructionsWriteResult = Schema.Struct({ hash: Schema.String });
export type InstructionsWriteResult = typeof InstructionsWriteResult.Type;

/** Makes a tool read a listed file through its own include mechanism. */
export const InstructionsShareInput = Schema.Struct({
  projectId: Schema.optionalKey(ProjectId),
  instanceId: ProviderInstanceId,
  fileId: InstructionFileId,
});
export type InstructionsShareInput = typeof InstructionsShareInput.Type;

/** The file that now carries the import line or configuration entry. */
export const InstructionsShareResult = Schema.Struct({ path: Schema.String });
export type InstructionsShareResult = typeof InstructionsShareResult.Type;

/** Marks one tool's style reaching others as intended, or checks it again. */
export const InstructionsAcceptStyleInput = Schema.Struct({
  projectId: Schema.optionalKey(ProjectId),
  from: ProviderInstanceId,
  hash: Schema.String,
  accepted: Schema.Boolean,
});
export type InstructionsAcceptStyleInput = typeof InstructionsAcceptStyleInput.Type;

/**
 * A user-level skill, plugin or MCP server the agents load, for comparing workstations. It
 * carries a name, a location and a hash, never the definition itself.
 */
export const ConfigInventoryItem = Schema.Struct({
  kind: Schema.Literals(["skill", "plugin", "mcp-server"]),
  name: Schema.String,
  /** A folder or config file, with the home folder written as `~`. */
  location: Schema.String,
  /** The tools that load it, as the user knows them. */
  tools: Schema.Array(Schema.String),
  /**
   * SHA-256, hex. A skill's or plugin's covers the files in its folder; an MCP server's covers its
   * definition with secret values left out.
   */
  hash: Schema.String,
});
export type ConfigInventoryItem = typeof ConfigInventoryItem.Type;

export const ConfigInventory = Schema.Struct({ items: Schema.Array(ConfigInventoryItem) });
export type ConfigInventory = typeof ConfigInventory.Type;

export const InstructionsErrorReason = Schema.Literals([
  "unknown-project",
  "unknown-file",
  "not-editable",
  "changed",
  "no-previous",
  "cannot-include",
  "io",
]);
export type InstructionsErrorReason = typeof InstructionsErrorReason.Type;

export class InstructionsError extends Schema.TaggedError<InstructionsError>()(
  "InstructionsError",
  {
    reason: InstructionsErrorReason,
    message: Schema.String,
    /** With `changed`: the hash on disk now. */
    currentHash: Schema.optionalKey(Schema.NullOr(Schema.String)),
    cause: Schema.optional(Schema.Defect()),
  },
) {}
