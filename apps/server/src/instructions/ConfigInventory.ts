// @effect-diagnostics-next-line nodeBuiltinImport:off -- one incremental digest over many files; Effect's Digest takes a single buffer.
import * as NodeCrypto from "node:crypto";

import type {
  ConfigInventory as ConfigInventoryValue,
  ConfigInventoryItem,
} from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

import * as AgentMcpServers from "../mcp/AgentMcpServers.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";

// Skills found in a checkout belong to that project, not to the workstation.
const PROJECT_SKILL_SCOPES = new Set(["project", "repo"]);
// Written by the OS, a runtime or a package manager on each machine, so identical skills would
// otherwise compare as different.
const MACHINE_LOCAL_ENTRIES = new Set([".DS_Store", "__pycache__", "node_modules", ".git"]);

// Claude Code's plugins/installed_plugins.json: install records under `<name>@<marketplace>`.
const decodeInstalledPlugins = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({ plugins: Schema.Record(Schema.String, Schema.Array(Schema.Unknown)) }),
  ),
);
const decodeInstallRecord = Schema.decodeUnknownOption(
  Schema.Struct({ scope: Schema.String, installPath: Schema.NonEmptyString }),
);

export class ConfigInventory extends Context.Service<
  ConfigInventory,
  {
    /**
     * The user-level skills in each tool's last provider check, Claude Code's user plugins and
     * the MCP servers in the agents' config files, by name, location and hash.
     */
    readonly list: Effect.Effect<ConfigInventoryValue>;
  }
>()("t3/instructions/ConfigInventory") {}

const make = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const providers = yield* ProviderRegistry.ProviderRegistry;
  const mcpServers = yield* AgentMcpServers.AgentMcpServers;

  /** Skip dependency trees before walking them. A linked skill root is fine; links
   * inside it do not make other folders part of the skill. */
  const hashLocation = Effect.fn("ConfigInventory.hashLocation")(function* (location: string) {
    const digest = NodeCrypto.createHash("sha256");
    const info = yield* fs.stat(location);
    const entries = info.type === "File" ? [""] : [];
    const directories = info.type === "Directory" ? [""] : [];
    for (const directory of directories) {
      for (const entry of yield* fs.readDirectoryEntries(path.join(location, directory))) {
        if (MACHINE_LOCAL_ENTRIES.has(entry.name)) continue;
        const relative = directory ? `${directory}/${entry.name}` : entry.name;
        if (entry.type === "Directory") directories.push(relative);
        if (entry.type === "File") entries.push(relative);
      }
    }
    for (const entry of entries.sort()) {
      digest.update(`${entry}\0`);
      yield* fs.stream(path.join(location, entry)).pipe(
        Stream.runForEach((bytes) =>
          Effect.sync(() => {
            digest.update(bytes);
          }),
        ),
      );
      digest.update("\0");
    }
    return digest.digest("hex");
  }, Effect.option);

  const list = Effect.fn("ConfigInventory.list")(function* () {
    const home = yield* HostProcess.HomeDirectory;
    const tilde = (file: string) =>
      file === home || file.startsWith(`${home}${path.sep}`) ? `~${file.slice(home.length)}` : file;
    const skills = new Map<string, { item: ConfigInventoryItem; tools: Array<string> }>();
    for (const provider of yield* providers.getProviders) {
      if (!provider.enabled) continue;
      const tool = provider.displayName ?? provider.instanceId;
      // Codex reports its catalog when a session opens, scoped to that workspace.
      const userSkills =
        provider.workspaceSnapshots?.flatMap((snapshot) =>
          snapshot.skills.filter((skill) => skill.scope === "user"),
        ) ?? [];
      for (const skill of [...provider.skills, ...userSkills]) {
        if (skill.scope !== undefined && PROJECT_SKILL_SCOPES.has(skill.scope)) continue;
        const folder =
          path.basename(skill.path) === "SKILL.md" ? path.dirname(skill.path) : skill.path;
        const key = `${skill.name}\n${folder}`;
        const known = skills.get(key);
        if (known !== undefined) {
          if (!known.tools.includes(tool)) known.tools.push(tool);
          continue;
        }
        const hash = yield* hashLocation(folder);
        if (Option.isNone(hash)) continue;
        const tools = [tool];
        skills.set(key, {
          item: {
            kind: "skill",
            name: skill.name,
            location: tilde(folder),
            tools,
            hash: hash.value,
          },
          tools,
        });
      }
    }
    const plugins: Array<ConfigInventoryItem> = [];
    const configDir =
      (yield* HostProcess.Environment).CLAUDE_CONFIG_DIR?.trim() || path.join(home, ".claude");
    const installed = yield* fs
      .readFileString(path.join(configDir, "plugins", "installed_plugins.json"))
      .pipe(Effect.option);
    const records = Option.flatMap(installed, decodeInstalledPlugins);
    for (const [name, entries] of Option.isSome(records)
      ? Object.entries(records.value.plugins)
      : []) {
      for (const entry of entries) {
        const record = decodeInstallRecord(entry);
        if (Option.isNone(record) || record.value.scope !== "user") continue;
        const hash = yield* hashLocation(record.value.installPath);
        if (Option.isNone(hash)) continue;
        const location = tilde(record.value.installPath);
        plugins.push({ kind: "plugin", name, location, tools: ["Claude"], hash: hash.value });
      }
    }
    const servers = (yield* mcpServers.list).servers.flatMap(
      (server): Array<ConfigInventoryItem> => {
        const hash = NodeCrypto.createHash("sha256")
          .update(AgentMcpServers.sameServerKey(server))
          .digest("hex");
        // One item per config file, so another workstation with fewer of them compares per file.
        const agentsByFile = new Map<string, Set<string>>();
        for (const source of server.sources) {
          if (source.project !== undefined) continue;
          const agents = agentsByFile.get(source.file) ?? new Set<string>();
          agents.add(source.agent);
          agentsByFile.set(source.file, agents);
        }
        return [...agentsByFile].map(([file, agents]) => ({
          kind: "mcp-server",
          name: server.name,
          location: file,
          tools: [...agents],
          hash,
        }));
      },
    );
    const items = [
      ...[...skills.values()].map(({ item }) => item),
      ...plugins,
      ...servers,
    ].toSorted(
      (left, right) =>
        left.kind.localeCompare(right.kind) ||
        left.name.localeCompare(right.name) ||
        left.location.localeCompare(right.location),
    );
    return { items };
  });

  return ConfigInventory.of({ list: list() });
});

export const layer = Layer.effect(ConfigInventory, make);
