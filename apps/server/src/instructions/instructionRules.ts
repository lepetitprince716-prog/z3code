/**
 * Where each agent CLI reads its instruction files, in load order.
 *
 * A rule is `confirmed` only when a recorded CLI report or the pinned SDK's own types show it;
 * everything else is inferred from the CLI's public conventions.
 */
import {
  INSTRUCTION_STYLE_BLOCK_END,
  INSTRUCTION_STYLE_BLOCK_START,
  type InstructionFileScope,
  type InstructionInclude,
  type InstructionLoadVia,
  type InstructionRuleBasis,
  type ProviderDriverKind,
  type ProviderInstanceId,
} from "@t3tools/contracts";
import * as Path from "effect/Path";

export interface RuleCandidate {
  readonly path: string;
  readonly via: InstructionLoadVia;
  readonly basis: InstructionRuleBasis;
  /** Offered for creation while missing. */
  readonly creatable?: boolean;
  /** A file can take precedence over one in another folder or scope. */
  readonly place?: StepPlace;
}

interface StepPlace {
  readonly scope: InstructionFileScope;
  /** Writes stay inside this folder. */
  readonly base: string;
  /** For `parent`: how many levels above the project root. */
  readonly up?: number;
}

export type RuleStep =
  /** The tool loads the first candidate that exists. */
  | (StepPlace & { readonly kind: "first"; readonly candidates: ReadonlyArray<RuleCandidate> })
  /** The tool loads every file with this extension under the folder. */
  | (StepPlace & {
      readonly kind: "folder";
      readonly folder: string;
      readonly extension: string;
      readonly via: InstructionLoadVia;
      readonly basis: InstructionRuleBasis;
    });

export type StyleRule =
  | { readonly kind: "output-style" }
  | { readonly kind: "block"; readonly path: string }
  | { readonly kind: "app-settings" }
  | { readonly kind: "unknown" };

export interface ToolRules {
  readonly steps: ReadonlyArray<RuleStep>;
  /** Follows `@path` import lines. */
  readonly imports: boolean;
  readonly include: InstructionInclude;
  readonly style: StyleRule;
  readonly checkedAgainst?: string;
  readonly trustedFoldersOnly?: boolean;
}

export interface ResolvedTool {
  readonly instanceId: ProviderInstanceId;
  readonly driver: ProviderDriverKind;
  readonly name: string;
  /** The tool's own user-level folder. */
  readonly home: string;
  /** Claude's default user folder, which OpenCode falls back to. */
  readonly claudeHome: string;
  /** Codex `project_doc_fallback_filenames`. */
  readonly fallbackNames: ReadonlyArray<string>;
  /** A local ACP command that runs Cursor's agent. */
  readonly cursor: boolean;
}

export interface ProjectChain {
  readonly root: string;
  /** The nearest folder at or above the root that holds `.git`; the root when there is none. */
  readonly gitRoot: string;
  /** The root's parent folders, nearest first, up to the filesystem root. */
  readonly parents: ReadonlyArray<string>;
}

const CODEX_REPORT = "Codex 0.177.3";
const CLAUDE_SDK_TYPES = "Claude Agent SDK 0.3.321";

const first = (place: StepPlace, candidates: ReadonlyArray<RuleCandidate>): RuleStep => ({
  kind: "first",
  ...place,
  candidates,
});

/** Folders from the git root down to the project root, outermost first, with their place. */
function repositoryFolders(chain: ProjectChain): ReadonlyArray<StepPlace> {
  const above = chain.parents.findIndex((folder) => folder === chain.gitRoot);
  const parents =
    above < 0
      ? []
      : chain.parents
          .slice(0, above + 1)
          .map((folder, index): StepPlace => ({ scope: "parent", base: folder, up: index + 1 }))
          .toReversed();
  return [...parents, { scope: "project", base: chain.root }];
}

/** Every parent folder up to the filesystem root, outermost first, then the project root. */
function allFolders(chain: ProjectChain): ReadonlyArray<StepPlace> {
  return [
    ...chain.parents
      .map((folder, index): StepPlace => ({ scope: "parent", base: folder, up: index + 1 }))
      .toReversed(),
    { scope: "project", base: chain.root },
  ];
}

function claudeRules(path: Path.Path, tool: ResolvedTool, chain?: ProjectChain): ToolRules {
  const user: StepPlace = { scope: "user", base: tool.home };
  const steps: Array<RuleStep> = [
    first(user, [
      { path: path.join(tool.home, "CLAUDE.md"), via: "direct", basis: "assumed", creatable: true },
    ]),
    {
      kind: "folder",
      ...user,
      folder: path.join(tool.home, "rules"),
      extension: ".md",
      via: "direct",
      basis: "assumed",
    },
  ];
  for (const place of chain === undefined ? [] : allFolders(chain)) {
    const project = place.scope === "project";
    steps.push(
      first(place, [
        {
          path: path.join(place.base, "CLAUDE.md"),
          via: "direct",
          basis: project ? "confirmed" : "assumed",
          creatable: project,
        },
      ]),
      first(place, [
        { path: path.join(place.base, ".claude", "CLAUDE.md"), via: "direct", basis: "assumed" },
      ]),
    );
    if (project) {
      steps.push({
        kind: "folder",
        ...place,
        folder: path.join(place.base, ".claude", "rules"),
        extension: ".md",
        via: "direct",
        basis: "assumed",
      });
    }
    steps.push(
      first(place, [
        { path: path.join(place.base, "CLAUDE.local.md"), via: "direct", basis: "assumed" },
      ]),
    );
  }
  return {
    steps,
    imports: true,
    include: "import-line",
    style: { kind: "output-style" },
    checkedAgainst: CLAUDE_SDK_TYPES,
  };
}

function codexRules(path: Path.Path, tool: ResolvedTool, chain?: ProjectChain): ToolRules {
  const steps: Array<RuleStep> = [
    first({ scope: "user", base: tool.home }, [
      { path: path.join(tool.home, "AGENTS.override.md"), via: "direct", basis: "assumed" },
      {
        path: path.join(tool.home, "AGENTS.md"),
        via: "direct",
        basis: "confirmed",
        creatable: true,
      },
    ]),
  ];
  for (const place of chain === undefined ? [] : repositoryFolders(chain)) {
    const atGitRoot = chain !== undefined && place.base === chain.gitRoot;
    steps.push(
      first(place, [
        { path: path.join(place.base, "AGENTS.override.md"), via: "direct", basis: "assumed" },
        {
          path: path.join(place.base, "AGENTS.md"),
          via: "direct",
          basis: atGitRoot ? "confirmed" : "assumed",
          creatable: place.scope === "project",
        },
        ...tool.fallbackNames.map((name): RuleCandidate => ({
          path: path.join(place.base, name),
          via: "fallback",
          basis: "assumed",
        })),
      ]),
    );
  }
  return {
    steps,
    imports: false,
    include: "none",
    style: { kind: "block", path: path.join(tool.home, "AGENTS.md") },
    checkedAgainst: CODEX_REPORT,
  };
}

function openCodeRules(path: Path.Path, tool: ResolvedTool, chain?: ProjectChain): ToolRules {
  const steps: Array<RuleStep> = [
    // Claude Code's user file only when OpenCode has none of its own.
    first({ scope: "user", base: tool.home }, [
      { path: path.join(tool.home, "AGENTS.md"), via: "direct", basis: "assumed", creatable: true },
      {
        path: path.join(tool.claudeHome, "CLAUDE.md"),
        place: { scope: "user", base: tool.claudeHome },
        via: "fallback",
        basis: "assumed",
      },
    ]),
  ];
  for (const place of chain === undefined ? [] : repositoryFolders(chain)) {
    steps.push(
      first(place, [
        {
          path: path.join(place.base, "AGENTS.md"),
          via: "direct",
          basis: "assumed",
          creatable: place.scope === "project",
        },
        { path: path.join(place.base, "CLAUDE.md"), via: "fallback", basis: "assumed" },
      ]),
    );
  }
  return {
    steps,
    imports: false,
    include: "config-entry",
    style: { kind: "block", path: path.join(tool.home, "AGENTS.md") },
  };
}

function piRules(path: Path.Path, tool: ResolvedTool, chain?: ProjectChain): ToolRules {
  const user: StepPlace = { scope: "user", base: tool.home };
  const steps: Array<RuleStep> = [];
  // A trusted project's prompt replaces only the user prompt with the same name.
  for (const name of ["SYSTEM.md", "APPEND_SYSTEM.md"]) {
    const candidates: Array<RuleCandidate> = [];
    if (chain) {
      candidates.push({
        path: path.join(chain.root, ".pi", name),
        place: { scope: "project", base: chain.root },
        via: "direct",
        basis: "assumed",
      });
    }
    candidates.push({ path: path.join(tool.home, name), via: "direct", basis: "assumed" });
    steps.push(first(user, candidates));
  }
  for (const place of [user, ...(chain ? allFolders(chain) : [])]) {
    steps.push(
      first(place, [
        { path: path.join(place.base, "AGENTS.override.md"), via: "direct", basis: "assumed" },
        {
          path: path.join(place.base, "AGENTS.md"),
          via: "direct",
          basis: "assumed",
          creatable: place.scope !== "parent",
        },
        { path: path.join(place.base, "AGENTS.MD"), via: "direct", basis: "assumed" },
        { path: path.join(place.base, "CLAUDE.md"), via: "fallback", basis: "assumed" },
        { path: path.join(place.base, "CLAUDE.MD"), via: "fallback", basis: "assumed" },
      ]),
    );
  }
  return {
    steps,
    imports: false,
    include: "none",
    style: { kind: "block", path: path.join(tool.home, "AGENTS.md") },
    checkedAgainst: "Pi 1.5.2",
    trustedFoldersOnly: true,
  };
}

function antigravityRules(path: Path.Path, tool: ResolvedTool, chain?: ProjectChain): ToolRules {
  const steps: Array<RuleStep> = [
    first({ scope: "user", base: tool.home }, [
      { path: path.join(tool.home, "GEMINI.md"), via: "direct", basis: "assumed", creatable: true },
    ]),
  ];
  for (const place of chain === undefined ? [] : repositoryFolders(chain)) {
    steps.push(
      first(place, [
        {
          path: path.join(place.base, "GEMINI.md"),
          via: "direct",
          basis: "assumed",
          creatable: place.scope === "project",
        },
      ]),
    );
  }
  return {
    steps,
    imports: true,
    include: "import-line",
    style: { kind: "block", path: path.join(tool.home, "GEMINI.md") },
  };
}

function cursorRules(path: Path.Path, chain?: ProjectChain): ToolRules {
  const steps: Array<RuleStep> = [];
  if (chain !== undefined) {
    const project: StepPlace = { scope: "project", base: chain.root };
    steps.push(
      first(project, [
        { path: path.join(chain.root, "AGENTS.md"), via: "direct", basis: "assumed" },
      ]),
      first(project, [
        { path: path.join(chain.root, "CLAUDE.md"), via: "fallback", basis: "assumed" },
      ]),
      {
        kind: "folder",
        ...project,
        folder: path.join(chain.root, ".cursor", "rules"),
        extension: ".mdc",
        via: "direct",
        basis: "assumed",
      },
    );
  }
  return { steps, imports: false, include: "none", style: { kind: "app-settings" } };
}

export function toolRules(
  path: Path.Path,
  tool: ResolvedTool,
  chain: ProjectChain | undefined,
): ToolRules {
  switch (tool.driver) {
    case "claudeAgent":
      return claudeRules(path, tool, chain);
    case "codex":
      return codexRules(path, tool, chain);
    case "opencode":
      return openCodeRules(path, tool, chain);
    case "pi":
      return piRules(path, tool, chain);
    case "antigravity":
      return antigravityRules(path, tool, chain);
    default:
      return tool.cursor
        ? cursorRules(path, chain)
        : { steps: [], imports: false, include: "none", style: { kind: "unknown" } };
  }
}

const IMPORT_LINE = /(?:^|\s)@((?:~\/|\.{1,2}\/|\/)?[^\s`'"()<>]+)/g;

/**
 * `@path` imports outside code: relative to the importing file, `~/` from the home folder.
 * Trailing sentence punctuation is not part of a path.
 */
export function importTargets(
  path: Path.Path,
  content: string,
  fromFile: string,
  home: string,
): ReadonlyArray<string> {
  const targets: Array<string> = [];
  let fenced = false;
  for (const line of content.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    const prose = line.replace(/`[^`]*`/g, " ");
    for (const match of prose.matchAll(IMPORT_LINE)) {
      const raw = (match[1] ?? "").replace(/[.,;:!?]+$/, "");
      if (raw.length === 0 || raw.includes("@")) continue;
      targets.push(
        raw.startsWith("~/")
          ? path.join(home, raw.slice(2))
          : path.resolve(path.dirname(fromFile), raw),
      );
    }
  }
  return targets;
}

/** The text between the style markers, trimmed; undefined when there is no complete block. */
export function styleBlock(content: string): string | undefined {
  const start = content.indexOf(INSTRUCTION_STYLE_BLOCK_START);
  if (start < 0) return undefined;
  const end = content.indexOf(
    INSTRUCTION_STYLE_BLOCK_END,
    start + INSTRUCTION_STYLE_BLOCK_START.length,
  );
  if (end < 0) return undefined;
  return content.slice(start + INSTRUCTION_STYLE_BLOCK_START.length, end).trim();
}

const FRONTMATTER = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/;

export function withoutFrontmatter(content: string): string {
  return content.replace(FRONTMATTER, "");
}

/** The `name:` in a Markdown file's frontmatter. */
export function frontmatterName(content: string): string | undefined {
  const frontmatter = FRONTMATTER.exec(content)?.[0];
  const name = frontmatter?.match(/^name:\s*(.+?)\s*$/m)?.[1];
  return name?.replace(/^["']|["']$/g, "");
}

const SIGNATURE_LINE_LENGTH = 20;

/** Lines long enough to identify a style without matching ordinary rules. */
export function styleSignature(style: string): ReadonlyArray<string> {
  return style
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[-*+>]|\d+\.)\s+/, "").trim())
    .filter((line) => line.length >= SIGNATURE_LINE_LENGTH);
}

/** Whether a tool's received text carries any identifying line of a style. */
export function carriesStyle(received: string, signature: ReadonlyArray<string>): boolean {
  return signature.some((line) => received.includes(line));
}
