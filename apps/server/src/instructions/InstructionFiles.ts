/** Agents' own instruction files, listed per tool and edited in place for Settings → Instructions. */
// @effect-diagnostics-next-line nodeBuiltinImport:off -- Effect's Digest is effectful; ids and hashes are computed inside plain loops.
import * as NodeCrypto from "node:crypto";

import {
  ClaudeSettings,
  CodexSettings,
  INSTRUCTION_STYLE_BLOCK_START,
  InstructionsError,
  ProviderDriverKind,
  resolveProviderInstanceEnabled,
  type InstructionFile,
  type InstructionFileScope,
  type InstructionFileUse,
  type InstructionLoad,
  type InstructionsAcceptStyleInput,
  type InstructionsFileContents,
  type InstructionsFileInput,
  type InstructionsShareInput,
  type InstructionsShareResult,
  type InstructionsListInput,
  type InstructionsOverview,
  type InstructionStyle,
  type InstructionStyleLeak,
  type InstructionsUndoInput,
  type InstructionsWriteInput,
  type InstructionsWriteResult,
  type InstructionTool,
  type ProviderInstanceConfig,
  type ProviderInstanceId,
} from "@t3tools/contracts";
import { mergeProviderInstanceEnvironment } from "@t3tools/provider-core/server/instanceEnvironment";
import { expandHomePath } from "@t3tools/provider-core/server/pathExpansion";
import { writeFileStringAtomically } from "@t3tools/shared/atomicWrite";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as KeyedLock from "@t3tools/shared/KeyedLock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import {
  applyEdits as applyJsoncEdits,
  modify as modifyJsonc,
  parse as parseJsonc,
} from "jsonc-parser";
import { parse as parseToml } from "smol-toml";

import * as ServerConfig from "../config.ts";
import * as ProjectStore from "../orchestration-v2/ProjectStore.ts";
import * as ProviderInstanceRegistry from "../provider/ProviderInstanceRegistry.ts";
import { deriveProviderInstanceConfigMap } from "../provider/ProviderInstanceRegistryHydration.ts";
import { resolveAntigravityUserHome } from "../provider/Drivers/AntigravitySkills.ts";
import { resolveClaudeHomePath } from "../provider/Drivers/ClaudeHome.ts";
import * as ServerSettings from "../serverSettings.ts";
import {
  carriesStyle,
  frontmatterName,
  importTargets,
  styleBlock,
  styleSignature,
  toolRules,
  withoutFrontmatter,
  type ProjectChain,
  type ResolvedTool,
  type RuleStep,
  type ToolRules,
} from "./instructionRules.ts";

export class InstructionFiles extends Context.Service<
  InstructionFiles,
  {
    /** Reads only the files the tools' loading rules name, and the files they import. */
    readonly list: (
      input: InstructionsListInput,
    ) => Effect.Effect<InstructionsOverview, InstructionsError>;
    readonly read: (
      input: InstructionsFileInput,
    ) => Effect.Effect<InstructionsFileContents, InstructionsError>;
    /** Keeps the overwritten version, and refuses when the file changed since it was read. */
    readonly write: (
      input: InstructionsWriteInput,
    ) => Effect.Effect<InstructionsWriteResult, InstructionsError>;
    /** Swaps the file with the version the last save replaced. */
    readonly undo: (
      input: InstructionsUndoInput,
    ) => Effect.Effect<InstructionsWriteResult, InstructionsError>;
    /** Adds an import line or a configuration entry; never copies the file's text. */
    readonly share: (
      input: InstructionsShareInput,
    ) => Effect.Effect<InstructionsShareResult, InstructionsError>;
    readonly acceptStyle: (
      input: InstructionsAcceptStyleInput,
    ) => Effect.Effect<void, InstructionsError>;
  }
>()("t3/instructions/InstructionFiles") {}

const MAX_IMPORT_DEPTH = 5;
// Instruction files are small; a larger file is still listed and loaded, not scanned.
const MAX_SCANNED_BYTES = 1024 * 1024;

const DRIVER_NAMES: Record<string, string> = {
  claudeAgent: "Claude Code",
  codex: "Codex",
  opencode: "OpenCode",
  pi: "Pi",
  antigravity: "Antigravity",
};

const decodeClaude = Schema.decodeUnknownOption(ClaudeSettings);
const decodeCodex = Schema.decodeUnknownOption(CodexSettings);
const PreviousVersion = Schema.fromJsonString(
  Schema.Struct({ path: Schema.String, content: Schema.String }),
);
const decodePrevious = Schema.decodeUnknownOption(PreviousVersion);
const encodePrevious = Schema.encodeSync(PreviousVersion);

const sha256 = (text: string) => NodeCrypto.createHash("sha256").update(text).digest("hex");
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

interface Slot {
  readonly id: string;
  readonly path: string;
  readonly scope: InstructionFileScope;
  readonly base: string;
}

/** Where a tool takes an import line or a configuration entry. */
interface ShareTarget {
  readonly include: ToolRules["include"];
  readonly user: string | undefined;
  readonly project: string | undefined;
  readonly userConfig?: string;
  readonly projectConfig?: string;
}

interface Survey {
  readonly overview: InstructionsOverview;
  readonly slots: ReadonlyMap<string, Slot>;
  readonly shares: ReadonlyMap<ProviderInstanceId, ShareTarget>;
  readonly chain: ProjectChain | undefined;
}

const AcceptedStyles = Schema.fromJsonString(
  Schema.Array(
    Schema.Struct({
      from: Schema.String,
      hash: Schema.String,
      reaches: Schema.Array(Schema.String),
    }),
  ),
);
const decodeAccepted = Schema.decodeUnknownOption(AcceptedStyles);
const encodeAccepted = Schema.encodeSync(AcceptedStyles);

/** The tool's own creatable file at that level: where an import line goes. */
function ownFile(rules: ToolRules, scope: "user" | "project"): string | undefined {
  for (const step of rules.steps) {
    if (step.kind !== "first" || step.scope !== scope) continue;
    const own = step.candidates.find((candidate) => candidate.creatable === true);
    if (own !== undefined) return own.path;
  }
  return undefined;
}

const ioError = (message: string) => (cause: unknown) =>
  new InstructionsError({ reason: "io", message, cause });

const make = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const tilde = (home: string, file: string) =>
    file === home || file.startsWith(`${home}${path.sep}`) ? `~${file.slice(home.length)}` : file;
  const config = yield* ServerConfig.ServerConfig;
  const settingsService = yield* ServerSettings.ServerSettingsService;
  const projects = yield* ProjectStore.ProjectStoreV2;
  const instances = yield* ProviderInstanceRegistry.ProviderInstanceRegistry;
  const locks = yield* KeyedLock.make<string>();
  const previousDir = path.join(config.stateDir, "instructions", "previous");
  const previousPath = (file: string) => path.join(previousDir, `${sha256(file)}.json`);

  const readText = (file: string) =>
    fs.readFileString(file).pipe(
      Effect.asSome,
      Effect.catchIf(
        (error) => error.reason._tag === "NotFound",
        () => Effect.succeed(Option.none<string>()),
      ),
    );
  const exists = (file: string) => fs.exists(file).pipe(Effect.orElseSucceed(() => false));
  const realPath = (file: string) => fs.realPath(file).pipe(Effect.orElseSucceed(() => file));

  /** Whether a file, or where a missing one would be created, resolves inside the folder. */
  const resolvesInside = Effect.fnUntraced(function* (file: string, base: string) {
    const realBase = yield* realPath(base);
    const target = (yield* exists(file))
      ? yield* realPath(file)
      : path.join(yield* realPath(path.dirname(file)), path.basename(file));
    return target === realBase || target.startsWith(`${realBase}${path.sep}`);
  });

  const acceptedPath = path.join(config.stateDir, "instructions", "accepted-styles.json");
  const readAccepted = readText(acceptedPath).pipe(
    Effect.map((text) => Option.getOrElse(Option.flatMap(text, decodeAccepted), () => [])),
    Effect.orElseSucceed(() => []),
  );

  /** Plain paths in an opencode.json `instructions` list; globs are left to OpenCode. */
  const configEntries = Effect.fnUntraced(function* (config: string, home: string) {
    const text = yield* readText(config).pipe(Effect.orElseSucceed(() => Option.none<string>()));
    if (Option.isNone(text)) return [];
    const parsed: unknown = parseJsonc(text.value);
    const entries = isRecord(parsed) ? parsed.instructions : undefined;
    if (!Array.isArray(entries)) return [];
    return entries.flatMap((entry) =>
      typeof entry !== "string" || /[*?[{]/.test(entry)
        ? []
        : [
            entry.startsWith("~/")
              ? path.join(home, entry.slice(2))
              : path.resolve(path.dirname(config), entry),
          ],
    );
  });

  const projectChain = Effect.fn("InstructionFiles.projectChain")(function* (root: string) {
    const parents: Array<string> = [];
    for (let folder = path.dirname(root); ; folder = path.dirname(folder)) {
      parents.push(folder);
      if (path.dirname(folder) === folder) break;
    }
    let gitRoot = root;
    for (const folder of [root, ...parents]) {
      if (yield* exists(path.join(folder, ".git"))) {
        gitRoot = folder;
        break;
      }
    }
    return { root, gitRoot, parents } satisfies ProjectChain;
  });

  const resolveTools = Effect.fn("InstructionFiles.resolveTools")(function* () {
    const home = yield* HostProcess.HomeDirectory;
    const hostEnvironment = yield* HostProcess.Environment;
    const platform = yield* HostProcess.Platform;
    const settings = yield* settingsService.getSettings.pipe(
      Effect.mapError(ioError("Could not read the server settings.")),
    );
    const variable = (environment: NodeJS.ProcessEnv, name: string) => {
      const value = environment[name]?.trim();
      return value === undefined || value.length === 0 ? undefined : path.resolve(value);
    };
    const tools: Array<ResolvedTool> = [];
    for (const [instanceId, entry] of Object.entries(deriveProviderInstanceConfigMap(settings)) as [
      ProviderInstanceId,
      ProviderInstanceConfig,
    ][]) {
      if (!resolveProviderInstanceEnabled(entry)) continue;
      const environment = yield* mergeProviderInstanceEnvironment(
        entry.environment,
        hostEnvironment,
      );
      const claudeHome = path.join(home, ".claude");
      const driver = entry.driver;
      let toolHome = home;
      let fallbackNames: ReadonlyArray<string> = [];
      let cursor = false;
      switch (driver) {
        case "claudeAgent":
          toolHome = yield* resolveClaudeHomePath(
            { homePath: Option.getOrUndefined(decodeClaude(entry.config ?? {}))?.homePath ?? "" },
            environment,
          );
          break;
        case "codex": {
          const homePath = Option.getOrUndefined(decodeCodex(entry.config ?? {}))?.homePath.trim();
          toolHome = homePath
            ? path.resolve(expandHomePath(homePath, home))
            : (variable(environment, "CODEX_HOME") ?? path.join(home, ".codex"));
          const configText = yield* readText(path.join(toolHome, "config.toml")).pipe(
            Effect.orElseSucceed(() => Option.none<string>()),
          );
          fallbackNames = Option.match(configText, {
            onNone: () => [],
            onSome: codexFallbackNames,
          });
          break;
        }
        case "opencode":
          toolHome = path.join(
            variable(environment, "XDG_CONFIG_HOME") ?? path.join(home, ".config"),
            "opencode",
          );
          break;
        case "pi": {
          // Pi expands `~` in this variable itself.
          const agentDir = environment.PI_CODING_AGENT_DIR?.trim();
          toolHome = agentDir
            ? path.resolve(expandHomePath(agentDir, home))
            : path.join(home, ".pi", "agent");
          break;
        }
        case "antigravity":
          toolHome = path.join(resolveAntigravityUserHome(platform, environment, home), ".gemini");
          break;
        default: {
          const command = isRecord(entry.config) ? entry.config.commandPath : undefined;
          cursor =
            typeof command === "string" && /^(cursor-agent|agent)$/.test(path.basename(command));
        }
      }
      tools.push({
        instanceId,
        driver: ProviderDriverKind.make(driver),
        name: entry.displayName ?? DRIVER_NAMES[driver] ?? (cursor ? "Cursor" : instanceId),
        home: toolHome,
        claudeHome,
        fallbackNames,
        cursor,
      });
    }
    return tools;
  });

  const survey = Effect.fn("InstructionFiles.survey")(function* (input: InstructionsListInput) {
    const home = yield* HostProcess.HomeDirectory;
    const shown = (file: string) => tilde(home, file);
    let chain: ProjectChain | undefined;
    if (input.projectId !== undefined) {
      const row = yield* projects.get(input.projectId).pipe(
        Effect.mapError(ioError("Could not read the project.")),
        Effect.flatMap(
          Option.match({
            onNone: () =>
              Effect.fail(
                new InstructionsError({
                  reason: "unknown-project",
                  message: "The project does not exist on this workstation.",
                }),
              ),
            onSome: Effect.succeed,
          }),
        ),
      );
      chain = yield* projectChain(row.workspaceRoot);
    }
    const tools = yield* resolveTools();

    const contents = new Map<string, Option.Option<string>>();
    const content = Effect.fnUntraced(function* (file: string) {
      const known = contents.get(file);
      if (known !== undefined) return known;
      const info = yield* fs.stat(file).pipe(Effect.option);
      const text =
        Option.isSome(info) && info.value.type === "File" && info.value.size <= MAX_SCANNED_BYTES
          ? yield* readText(file).pipe(Effect.orElseSucceed(() => Option.none<string>()))
          : Option.none<string>();
      contents.set(file, text);
      return text;
    });
    const sizeOf = (file: string) =>
      fs.stat(file).pipe(
        Effect.map((info) => Number(info.size)),
        Effect.orElseSucceed(() => 0),
      );

    const slots = new Map<string, Slot>();
    const slotByPath = new Map<string, Slot>();
    const uses = new Map<string, Array<InstructionFileUse>>();
    const creatable = new Set<string>();
    const idFor = (
      file: string,
      place: { scope: InstructionFileScope; base: string; up?: number },
      instanceId: ProviderInstanceId,
    ) => {
      const relative = (from: string) => path.relative(from, file).split(path.sep).join("/");
      switch (place.scope) {
        case "project":
          return `project/${relative(place.base)}`;
        case "parent":
          return `parent/${place.up ?? 1}/${relative(place.base)}`;
        case "user":
          return file.startsWith(`${home}${path.sep}`)
            ? `home/${relative(home)}`
            : `tool/${instanceId}/${relative(place.base)}`;
      }
    };
    const addSlot = (
      file: string,
      place: { scope: InstructionFileScope; base: string; up?: number },
      instanceId: ProviderInstanceId,
    ) => {
      const existing = slotByPath.get(file);
      if (existing !== undefined) return existing;
      const slot: Slot = {
        id: idFor(file, place, instanceId),
        path: file,
        scope: place.scope,
        base: place.base,
      };
      slots.set(slot.id, slot);
      slotByPath.set(file, slot);
      return slot;
    };
    const addUse = (file: string, use: InstructionFileUse) => {
      const list = uses.get(file) ?? [];
      if (!list.some((known) => known.instanceId === use.instanceId)) list.push(use);
      uses.set(file, list);
    };

    const stepFiles = Effect.fnUntraced(function* (step: RuleStep, tool: ResolvedTool) {
      if (step.kind === "folder") {
        const names = yield* fs
          .readDirectory(step.folder, { recursive: true })
          .pipe(Effect.orElseSucceed(() => []));
        return names
          .filter((name) => name.endsWith(step.extension))
          .toSorted()
          .map((name) => ({
            file: path.join(step.folder, name),
            base: step.base,
            via: step.via,
            basis: step.basis,
          }));
      }
      for (const candidate of step.candidates) {
        if (yield* exists(candidate.path)) {
          return [{ ...candidate, file: candidate.path, base: candidate.base ?? step.base }];
        }
        // A tool's own file, offered while missing: creating it ends a fallback that comes after it.
        if (candidate.creatable === true) {
          const slot = addSlot(
            candidate.path,
            { ...step, base: candidate.base ?? step.base },
            tool.instanceId,
          );
          creatable.add(slot.path);
          addUse(slot.path, { instanceId: tool.instanceId, via: candidate.via });
        }
      }
      return [];
    });

    const toolViews: Array<InstructionTool> = [];
    const shares = new Map<ProviderInstanceId, ShareTarget>();
    const received = new Map<ProviderInstanceId, string>();
    const styleTexts = new Map<ProviderInstanceId, string>();
    for (const tool of tools) {
      const rules: ToolRules = toolRules(path, tool, chain);
      const loads: Array<InstructionLoad> = [];
      const texts: Array<string> = [];
      const visited = new Set<string>();
      const load = Effect.fnUntraced(function* (
        file: string,
        via: InstructionLoad["via"],
        basis: InstructionLoad["basis"],
        depth: number,
      ): Effect.fn.Return<void> {
        if (visited.has(file)) return;
        visited.add(file);
        const slot = slotByPath.get(file);
        addUse(file, { instanceId: tool.instanceId, via });
        const text = yield* content(file);
        loads.push({
          ...(slot === undefined ? {} : { fileId: slot.id }),
          path: shown(file),
          bytes: yield* sizeOf(file),
          via,
          depth,
          basis,
        });
        if (Option.isNone(text)) return;
        texts.push(text.value);
        if (!rules.imports || depth >= MAX_IMPORT_DEPTH) return;
        for (const target of importTargets(path, text.value, file, home)) {
          if (yield* exists(target)) yield* load(target, "import", basis, depth + 1);
        }
      });
      for (const step of rules.steps) {
        for (const found of yield* stepFiles(step, tool)) {
          addSlot(found.file, { ...step, base: found.base }, tool.instanceId);
          yield* load(found.file, found.via, found.basis, 0);
        }
      }
      const shareTarget = {
        include: rules.include,
        user: ownFile(rules, "user"),
        project: ownFile(rules, "project"),
        ...(rules.include === "config-entry"
          ? {
              userConfig: path.join(tool.home, "opencode.json"),
              ...(chain === undefined
                ? {}
                : { projectConfig: path.join(chain.root, "opencode.json") }),
            }
          : {}),
      } satisfies ShareTarget;
      shares.set(tool.instanceId, shareTarget);
      for (const config of [shareTarget.userConfig, shareTarget.projectConfig]) {
        if (config === undefined) continue;
        for (const entry of yield* configEntries(config, home)) {
          if (yield* exists(entry)) yield* load(entry, "import", "assumed", 0);
        }
      }

      let style: InstructionStyle;
      switch (rules.style.kind) {
        case "output-style": {
          const found = yield* claudeOutputStyle(tool.home, chain?.root);
          if (found === undefined) {
            style = { kind: "output-style" };
            break;
          }
          if (found.file === undefined) {
            style = { kind: "output-style", name: found.name };
            break;
          }
          const slot = addSlot(found.file.path, found.file.place, tool.instanceId);
          addUse(found.file.path, { instanceId: tool.instanceId, via: "style" });
          styleTexts.set(tool.instanceId, found.file.body);
          style = { kind: "output-style", name: found.name, fileId: slot.id };
          break;
        }
        case "block": {
          const slot = slotByPath.get(rules.style.path);
          const text = Option.getOrUndefined(yield* content(rules.style.path));
          const block = text === undefined ? undefined : styleBlock(text);
          if (block !== undefined && block.length > 0) styleTexts.set(tool.instanceId, block);
          style = slot === undefined ? { kind: "unknown" } : { kind: "block", fileId: slot.id };
          break;
        }
        default:
          style = { kind: rules.style.kind };
      }

      received.set(tool.instanceId, texts.join("\n"));
      const instance =
        chain === undefined ? undefined : yield* instances.getInstance(tool.instanceId);
      const reported =
        chain === undefined ? undefined : instance?.instructionSourcesForCwd?.(chain.root);
      const sources = reported === undefined ? undefined : [...new Set(reported.map(shown))];
      const predicted = loads.filter((entry) => entry.via !== "style");
      const different =
        sources !== undefined &&
        (sources.length !== predicted.length ||
          predicted.some((entry, index) => sources[index] !== entry.path));
      toolViews.push({
        instanceId: tool.instanceId,
        driver: tool.driver,
        name: tool.name,
        loads,
        ...(different
          ? { lastSessionFiles: sources }
          : sources !== undefined
            ? { matchesLastSession: true }
            : {}),
        totalBytes: loads.reduce((total, entry) => total + entry.bytes, 0),
        include: rules.include,
        style,
        ...(rules.checkedAgainst === undefined ? {} : { checkedAgainst: rules.checkedAgainst }),
        ...(rules.trustedFoldersOnly === true ? { trustedFoldersOnly: true } : {}),
      });
    }

    const accepted = yield* readAccepted;
    const leaks: Array<InstructionStyleLeak> = [];
    for (const [from, text] of styleTexts) {
      const signature = styleSignature(text);
      const reaches = toolViews
        .filter(
          (view) =>
            view.instanceId !== from &&
            carriesStyle(received.get(view.instanceId) ?? "", signature),
        )
        .map((view) => view.instanceId);
      if (reaches.length === 0) continue;
      const hash = sha256(text);
      // Accepted until the style text changes or reaches a tool the user did not accept.
      const intended = accepted.some(
        (entry) =>
          entry.from === from &&
          entry.hash === hash &&
          reaches.every((reached) => entry.reaches.includes(reached)),
      );
      leaks.push({ from, reaches, hash, accepted: intended });
    }

    const files: Array<InstructionFile> = [];
    for (const slot of slots.values()) {
      const fileExists = !creatable.has(slot.path) || (yield* exists(slot.path));
      const text = fileExists ? yield* content(slot.path) : Option.none<string>();
      files.push({
        id: slot.id,
        path: shown(slot.path),
        scope: slot.scope,
        exists: fileExists,
        ...(fileExists ? { bytes: yield* sizeOf(slot.path) } : {}),
        ...(Option.isSome(text) ? { hash: sha256(text.value) } : {}),
        editable: yield* resolvesInside(slot.path, slot.base),
        previous: fileExists && (yield* exists(previousPath(slot.path))),
        styleBlock: Option.isSome(text) && text.value.includes(INSTRUCTION_STYLE_BLOCK_START),
        tools: uses.get(slot.path) ?? [],
      });
    }

    return {
      overview: {
        ...(chain === undefined ? {} : { projectRoot: shown(chain.root) }),
        files,
        tools: toolViews,
        leaks,
      },
      slots,
      shares,
      chain,
    } satisfies Survey;
  });

  /** Claude's `outputStyle`, the later settings file winning, and the Markdown file that defines it. */
  const claudeOutputStyle = Effect.fnUntraced(function* (claudeHome: string, root?: string) {
    const settingsFiles = [
      path.join(claudeHome, "settings.json"),
      ...(root === undefined
        ? []
        : [
            path.join(root, ".claude", "settings.json"),
            path.join(root, ".claude", "settings.local.json"),
          ]),
    ];
    let name: string | undefined;
    for (const file of settingsFiles) {
      const text = yield* readText(file).pipe(Effect.orElseSucceed(() => Option.none<string>()));
      if (Option.isNone(text)) continue;
      const parsed: unknown = parseJsonc(text.value);
      if (isRecord(parsed) && typeof parsed.outputStyle === "string") name = parsed.outputStyle;
    }
    if (name === undefined) return undefined;
    const places = [
      ...(root === undefined
        ? []
        : [
            {
              scope: "project" as const,
              base: root,
              folder: path.join(root, ".claude", "output-styles"),
            },
          ]),
      { scope: "user" as const, base: claudeHome, folder: path.join(claudeHome, "output-styles") },
    ];
    for (const place of places) {
      const names = yield* fs.readDirectory(place.folder).pipe(Effect.orElseSucceed(() => []));
      for (const entry of names.filter((candidate) => candidate.endsWith(".md")).toSorted()) {
        const file = path.join(place.folder, entry);
        const text = yield* readText(file).pipe(Effect.orElseSucceed(() => Option.none<string>()));
        if (Option.isNone(text)) continue;
        if (entry.slice(0, -3) === name || frontmatterName(text.value) === name) {
          return {
            name,
            file: {
              path: file,
              place: { scope: place.scope, base: place.base },
              body: withoutFrontmatter(text.value).trim(),
            },
          };
        }
      }
    }
    return { name, file: undefined };
  });

  const findFile = Effect.fnUntraced(function* (
    projectId: InstructionsListInput["projectId"],
    fileId: string,
  ) {
    const { overview, slots } = yield* survey(projectId === undefined ? {} : { projectId });
    const slot = slots.get(fileId);
    const file = overview.files.find((candidate) => candidate.id === fileId);
    if (slot === undefined || file === undefined) {
      return yield* new InstructionsError({
        reason: "unknown-file",
        message: "That file is not one the tools on this workstation load.",
      });
    }
    return { slot, file };
  });

  const requireEditable = (file: InstructionFile) =>
    file.editable
      ? Effect.void
      : Effect.fail(
          new InstructionsError({
            reason: "not-editable",
            message: `${file.path} resolves outside the folder its tool reads it from, so z3code does not write it.`,
          }),
        );

  const currentHash = (file: string) =>
    readText(file).pipe(
      Effect.map(Option.map(sha256)),
      Effect.map(Option.getOrNull),
      Effect.mapError(ioError(`Could not read ${file}.`)),
    );

  const changed = (current: string | null) =>
    new InstructionsError({
      reason: "changed",
      message: "The file changed on disk after it was read.",
      currentHash: current,
    });

  const replace = Effect.fnUntraced(function* (file: string, next: string) {
    const current = yield* readText(file).pipe(Effect.mapError(ioError(`Could not read ${file}.`)));
    if (Option.isSome(current)) {
      yield* writeFileStringAtomically({
        filePath: previousPath(file),
        contents: encodePrevious({ path: file, content: current.value }),
      }).pipe(Effect.mapError(ioError("Could not keep the previous version.")));
    }
    yield* writeFileStringAtomically({ filePath: file, contents: next }).pipe(
      Effect.mapError(ioError(`Could not write ${file}.`)),
    );
    return { hash: sha256(next) };
  });

  const withPlatform = <A, E>(effect: Effect.Effect<A, E, FileSystem.FileSystem | Path.Path>) =>
    effect.pipe(
      Effect.provideService(FileSystem.FileSystem, fs),
      Effect.provideService(Path.Path, path),
    );

  const list = Effect.fn("InstructionFiles.list")(function* (input: InstructionsListInput) {
    return (yield* survey(input)).overview;
  }, withPlatform);

  const read = Effect.fn("InstructionFiles.read")(function* (input: InstructionsFileInput) {
    const { slot } = yield* findFile(input.projectId, input.fileId);
    const text = yield* readText(slot.path).pipe(
      Effect.mapError(ioError(`Could not read ${slot.path}.`)),
    );
    if (Option.isNone(text)) {
      return yield* new InstructionsError({
        reason: "unknown-file",
        message: "The file does not exist yet.",
      });
    }
    return { content: text.value, hash: sha256(text.value) };
  }, withPlatform);

  const write = Effect.fn("InstructionFiles.write")(function* (input: InstructionsWriteInput) {
    const { slot, file } = yield* findFile(input.projectId, input.fileId);
    yield* requireEditable(file);
    return yield* locks.withLock(
      slot.path,
      Effect.gen(function* () {
        const current = yield* currentHash(slot.path);
        if (current !== input.expectedHash) return yield* changed(current);
        return yield* replace(slot.path, input.content);
      }),
    );
  }, withPlatform);

  const undo = Effect.fn("InstructionFiles.undo")(function* (input: InstructionsUndoInput) {
    const { slot, file } = yield* findFile(input.projectId, input.fileId);
    yield* requireEditable(file);
    return yield* locks.withLock(
      slot.path,
      Effect.gen(function* () {
        const current = yield* currentHash(slot.path);
        if (current !== input.expectedHash) return yield* changed(current);
        const stored = yield* readText(previousPath(slot.path)).pipe(
          Effect.mapError(ioError("Could not read the previous version.")),
        );
        const previous = Option.flatMap(stored, decodePrevious);
        if (Option.isNone(previous) || previous.value.path !== slot.path) {
          return yield* new InstructionsError({
            reason: "no-previous",
            message: "z3code kept no earlier version of this file.",
          });
        }
        return yield* replace(slot.path, previous.value.content);
      }),
    );
  }, withPlatform);

  const cannotInclude = (message: string) =>
    new InstructionsError({ reason: "cannot-include", message });

  const share = Effect.fn("InstructionFiles.share")(function* (input: InstructionsShareInput) {
    const home = yield* HostProcess.HomeDirectory;
    const { overview, slots, shares } = yield* survey(
      input.projectId === undefined ? {} : { projectId: input.projectId },
    );
    const slot = slots.get(input.fileId);
    if (slot === undefined || overview.files.find((file) => file.id === slot.id)?.exists !== true) {
      return yield* new InstructionsError({
        reason: "unknown-file",
        message: "That file is not one the tools on this workstation load.",
      });
    }
    const target = shares.get(input.instanceId);
    if (target === undefined || target.include === "none") {
      return yield* cannotInclude("That tool cannot include another file.");
    }
    const level = slot.scope === "user" ? "user" : "project";
    const into =
      target.include === "import-line"
        ? level === "user"
          ? target.user
          : target.project
        : level === "user"
          ? target.userConfig
          : target.projectConfig;
    if (into === undefined) {
      return yield* cannotInclude("Choose a project to share a project file.");
    }
    if (into === slot.path) return { path: tilde(home, into) };
    if (!(yield* resolvesInside(into, path.dirname(into)))) {
      return yield* new InstructionsError({
        reason: "not-editable",
        message: `${tilde(home, into)} resolves outside its tool's folder, so z3code does not write it.`,
      });
    }
    const relative = (from: string) => path.relative(from, slot.path).split(path.sep).join("/");
    yield* locks.withLock(
      into,
      Effect.gen(function* () {
        const current = Option.getOrElse(
          yield* readText(into).pipe(Effect.mapError(ioError(`Could not read ${into}.`))),
          () => "",
        );
        if (target.include === "import-line") {
          const line = `@${
            level === "user" && slot.path.startsWith(`${home}${path.sep}`)
              ? `~/${relative(home)}`
              : relative(path.dirname(into))
          }`;
          if (current.split(/\r?\n/).some((existing) => existing.trim() === line)) return;
          const separator = current.length === 0 || current.endsWith("\n") ? "" : "\n";
          yield* replace(into, `${current}${separator}${line}\n`);
          return;
        }
        const entry = level === "user" ? slot.path : relative(path.dirname(into));
        const text = current.trim().length === 0 ? "{}\n" : current;
        const parsed: unknown = parseJsonc(text);
        const listed = isRecord(parsed) ? parsed.instructions : undefined;
        if (Array.isArray(listed) && listed.includes(entry)) return;
        const formattingOptions = { insertSpaces: true, tabSize: 2 };
        const edits = Array.isArray(listed)
          ? modifyJsonc(text, ["instructions", -1], entry, {
              formattingOptions,
              isArrayInsertion: true,
            })
          : modifyJsonc(text, ["instructions"], [entry], { formattingOptions });
        yield* replace(into, applyJsoncEdits(text, edits));
      }),
    );
    return { path: tilde(home, into) };
  }, withPlatform);

  const acceptStyle = Effect.fn("InstructionFiles.acceptStyle")(function* (
    input: InstructionsAcceptStyleInput,
  ) {
    const leak = input.accepted
      ? (yield* survey(
          input.projectId === undefined ? {} : { projectId: input.projectId },
        )).overview.leaks.find(
          (candidate) => candidate.from === input.from && candidate.hash === input.hash,
        )
      : undefined;
    yield* locks.withLock(
      acceptedPath,
      Effect.gen(function* () {
        const others = (yield* readAccepted).filter((entry) => entry.from !== input.from);
        const next =
          leak === undefined
            ? others
            : [...others, { from: leak.from, hash: leak.hash, reaches: [...leak.reaches] }];
        yield* writeFileStringAtomically({
          filePath: acceptedPath,
          contents: encodeAccepted(next),
        }).pipe(Effect.mapError(ioError("Could not record the accepted style.")));
      }),
    );
  }, withPlatform);

  return InstructionFiles.of({ list, read, write, undo, share, acceptStyle });
});

export const layer = Layer.effect(InstructionFiles, make);

/** Codex reads these names where a folder has no AGENTS.md; only plain file names are kept. */
export function codexFallbackNames(text: string): ReadonlyArray<string> {
  let parsed: unknown;
  try {
    parsed = parseToml(text);
  } catch {
    return [];
  }
  const names = isRecord(parsed) ? parsed.project_doc_fallback_filenames : undefined;
  return Array.isArray(names)
    ? names.filter(
        (name): name is string =>
          typeof name === "string" && name.length > 0 && !/[\\/]/.test(name) && name !== "..",
      )
    : [];
}
