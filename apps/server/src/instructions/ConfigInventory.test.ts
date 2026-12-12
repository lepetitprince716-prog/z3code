import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import {
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
  type ServerProviderSkill,
} from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

import * as AgentMcpServers from "../mcp/AgentMcpServers.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import * as ConfigInventory from "./ConfigInventory.ts";

const provider = (
  driver: string,
  displayName: string,
  enabled: boolean,
  skills: ReadonlyArray<ServerProviderSkill>,
): ServerProvider => ({
  driver: ProviderDriverKind.make(driver),
  instanceId: ProviderInstanceId.make(driver),
  displayName,
  enabled,
  installed: true,
  version: null,
  status: "ready",
  checkedAt: "2026-12-12T00:00:00Z",
  auth: { status: "authenticated" },
  models: [],
  skills: [...skills],
  slashCommands: [],
});

const write = (file: string, text: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* fs.makeDirectory(path.dirname(file), { recursive: true });
    yield* fs.writeFileString(file, text);
  });

it.effect("lists user-level skills, plugins and MCP servers by name, location and hash only", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const scratch = yield* fs.makeTempDirectoryScoped({ prefix: "z3code-inventory-" });
    const home = path.join(scratch, "home");
    const review = path.join(home, ".claude", "skills", "review");
    const project = path.join(scratch, "project", ".claude", "skills", "local");
    yield* write(path.join(review, "SKILL.md"), "---\nname: review\n---\nReview the diff.\n");
    yield* write(path.join(review, "scripts", "run.sh"), "echo one\n");
    yield* write(path.join(project, "SKILL.md"), "---\nname: local\n---\n");
    const codexConfig = (args: string, secret: string) =>
      [
        "[mcp_servers.search]",
        'command = "search-server"',
        `args = [${args}]`,
        `env = { API_KEY = "${secret}" }`,
        "",
      ].join("\n");
    yield* write(path.join(home, ".codex", "config.toml"), codexConfig('"--fast"', "sk-first"));
    const plugin = path.join(home, ".claude", "plugins", "cache", "shop", "tools", "1.0.0");
    yield* write(path.join(plugin, ".claude-plugin", "plugin.json"), '{"name":"tools"}');
    yield* write(
      path.join(home, ".claude", "plugins", "installed_plugins.json"),
      JSON.stringify({
        plugins: {
          "tools@shop": [
            { scope: "user", installPath: plugin },
            { scope: "project", installPath: plugin, projectPath: project },
          ],
        },
      }),
    );
    yield* write(
      path.join(home, ".claude.json"),
      JSON.stringify({
        mcpServers: {
          search: { command: "search-server", args: ["--fast"], env: { API_KEY: "sk-first" } },
        },
      }),
    );

    const skill = { name: "review", path: path.join(review, "SKILL.md"), enabled: true };
    const providers = [
      provider("claudeAgent", "Claude", true, [
        { ...skill, scope: "user" },
        { name: "local", path: path.join(project, "SKILL.md"), scope: "project", enabled: true },
      ]),
      provider("opencode", "OpenCode", true, [skill]),
      {
        ...provider("codex", "Codex", true, []),
        workspaceSnapshots: [
          {
            cwd: project,
            checkedAt: "2026-12-12T00:00:00Z",
            slashCommands: [],
            skills: [
              { ...skill, scope: "user" },
              { ...skill, scope: "system", name: "built-in" },
              { ...skill, scope: "repo", name: "project-only" },
            ],
          },
        ],
      },
      provider("antigravity", "Antigravity", false, [skill]),
    ];
    const inventory = yield* ConfigInventory.ConfigInventory.pipe(
      Effect.provide(
        ConfigInventory.layer.pipe(
          Layer.provide(
            Layer.mergeAll(
              AgentMcpServers.layer,
              Layer.mock(ProviderRegistry.ProviderRegistry)({
                getProviders: Effect.succeed(providers),
              }),
            ),
          ),
        ),
      ),
    );
    const list = inventory.list.pipe(
      Effect.provideService(HostProcess.HomeDirectory, home),
      Effect.provideService(HostProcess.Environment, {}),
    );

    const hashAt = (
      inventoryValue: { readonly items: ReadonlyArray<{ location: string; hash: string }> },
      location: string,
    ) => inventoryValue.items.find((item) => item.location === location)?.hash;

    const first = yield* list;
    // The same server in two tools' files is one item per file, with one hash.
    assert.deepStrictEqual(
      first.items.map(({ kind, name, location, tools }) => [kind, name, location, tools]),
      [
        ["mcp-server", "search", "~/.claude.json", ["Claude"]],
        ["mcp-server", "search", "~/.codex/config.toml", ["Codex"]],
        ["plugin", "tools@shop", "~/.claude/plugins/cache/shop/tools/1.0.0", ["Claude"]],
        ["skill", "review", "~/.claude/skills/review", ["Claude", "OpenCode", "Codex"]],
      ],
    );
    assert.strictEqual(hashAt(first, "~/.claude.json"), hashAt(first, "~/.codex/config.toml"));
    const wire = JSON.stringify(first);
    for (const definition of [
      "search-server",
      "--fast",
      "sk-first",
      "API_KEY",
      "Review the diff",
    ]) {
      assert.notInclude(wire, definition);
    }

    const skillAt = "~/.claude/skills/review";
    const codexAt = "~/.codex/config.toml";
    // Files the OS or a runtime writes on each machine leave the hash alone.
    yield* write(path.join(review, ".DS_Store"), "finder");
    yield* write(path.join(review, "scripts", "__pycache__", "run.cpython-312.pyc"), "bytecode");
    assert.strictEqual(hashAt(yield* list, skillAt), hashAt(first, skillAt));

    // A script beside SKILL.md counts toward the skill's hash.
    yield* write(path.join(review, "scripts", "run.sh"), "echo two\n");
    // Secret values are left out of the definition, so changing one alone keeps the hash.
    yield* write(path.join(home, ".codex", "config.toml"), codexConfig('"--fast"', "sk-second"));
    const second = yield* list;
    assert.notStrictEqual(hashAt(second, skillAt), hashAt(first, skillAt));
    assert.strictEqual(hashAt(second, codexAt), hashAt(first, codexAt));

    yield* write(path.join(home, ".codex", "config.toml"), codexConfig('"--slow"', "sk-second"));
    assert.notStrictEqual(hashAt(yield* list, codexAt), hashAt(first, codexAt));
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
