import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { ProviderDriverKind } from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

import * as AgentMcpServers from "./AgentMcpServers.ts";
import { parseClaudeJson, parseCodexToml } from "./AgentMcpServers.ts";

it("brings references along and leaves written secrets for the user", () => {
  const [server] = parseClaudeJson(
    JSON.stringify({
      mcpServers: {
        tracker: {
          type: "http",
          url: "https://tracker.example/mcp",
          headers: {
            Authorization: "Bearer sk-live-123",
            "X-Team": "${TEAM_ID}",
            "X-Key": "${KEY:-sk-live-456}",
          },
        },
      },
    }),
  );
  assert.deepStrictEqual(server?.transport, {
    type: "http",
    url: "https://tracker.example/mcp",
    headers: [
      { name: "Authorization", value: "", sensitive: true },
      { name: "X-Team", value: "${TEAM_ID}", sensitive: false },
      { name: "X-Key", value: "", sensitive: true },
    ],
  });
  assert.deepStrictEqual(server?.valuesToEnter, ["Authorization header", "X-Key header"]);
});

it("reads Codex's passed-through variables and bearer token as references", () => {
  const servers = parseCodexToml(`
[mcp_servers.notes]
command = "notes-mcp"
args = ["--stdio"]
env_vars = ["NOTES_HOME", "NOTES_TEAM"]
cwd = "/srv"

[mcp_servers.notes.env]
NOTES_TEAM = "\${TEAM}"

[mcp_servers.tracker]
url = "https://tracker.example/mcp"
bearer_token_env_var = "TRACKER_TOKEN"
enabled = false
`);
  assert.deepStrictEqual(
    servers.map(({ name, transport, dropped, disabled }) => ({
      name,
      transport,
      dropped,
      disabled,
    })),
    [
      {
        name: "notes",
        transport: {
          type: "stdio",
          command: "notes-mcp",
          args: ["--stdio"],
          // The value written out wins over the one passed through; an unset one is skipped.
          env: [
            { name: "NOTES_TEAM", value: "${TEAM}", sensitive: false },
            { name: "NOTES_HOME", value: "${NOTES_HOME:-}", sensitive: false },
          ],
        },
        dropped: ["cwd"],
        disabled: false,
      },
      {
        name: "tracker",
        transport: {
          type: "http",
          url: "https://tracker.example/mcp",
          headers: [{ name: "Authorization", value: "Bearer ${TRACKER_TOKEN}", sensitive: false }],
        },
        dropped: [],
        disabled: true,
      },
    ],
  );
});

it.effect("lists a server several agents share once, with each file", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const home = yield* fs.makeTempDirectoryScoped();
    const notes = { command: "notes-mcp", args: ["private-argument"] };
    yield* fs.writeFileString(
      path.join(home, ".claude.json"),
      JSON.stringify({ mcpServers: { notes, old: { type: "sse", url: "https://old.example" } } }),
    );
    yield* fs.makeDirectory(path.join(home, ".gemini", "antigravity"), { recursive: true });
    yield* fs.writeFileString(
      path.join(home, ".gemini", "antigravity", "mcp_config.json"),
      `{ // mine\n "mcpServers": ${JSON.stringify({ notes })} }`,
    );
    const agentServers = yield* AgentMcpServers.AgentMcpServers;
    const { servers } = yield* agentServers
      .list()
      .pipe(
        Effect.provideService(HostProcess.HomeDirectory, home),
        Effect.provideService(HostProcess.Environment, {}),
      );
    const clients = AgentMcpServers.clientInventory({ servers });
    assert.deepStrictEqual(
      clients.servers.map((server) => server.transportKind),
      ["stdio", "sse"],
    );
    assert.notMatch(JSON.stringify(clients), /notes-mcp|private-argument|old\.example/);
    assert.deepStrictEqual(
      servers.map(({ name, unsupported, sources }) => ({ name, unsupported, sources })),
      [
        {
          name: "notes",
          unsupported: undefined,
          sources: [
            {
              agent: "Claude",
              driver: ProviderDriverKind.make("claudeAgent"),
              file: "~/.claude.json",
            },
            {
              agent: "Antigravity",
              driver: ProviderDriverKind.make("antigravity"),
              file: "~/.gemini/antigravity/mcp_config.json",
            },
          ],
        },
        {
          name: "old",
          unsupported: "sse",
          sources: [
            {
              agent: "Claude",
              driver: ProviderDriverKind.make("claudeAgent"),
              file: "~/.claude.json",
            },
          ],
        },
      ],
    );
  }).pipe(
    Effect.scoped,
    Effect.provide(AgentMcpServers.layer.pipe(Layer.provideMerge(NodeServices.layer))),
  ),
);

it.effect("includes only the selected checkout's MCP files and keeps their contents local", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const home = yield* fs.makeTempDirectoryScoped();
    const root = path.join(home, "notebook");
    const lamp = { command: "private-command", args: ["private-argument"] };
    yield* fs.makeDirectory(path.join(root, ".codex"), { recursive: true });
    yield* fs.writeFileString(
      path.join(home, ".claude.json"),
      JSON.stringify({
        projects: {
          [root]: { mcpServers: { lamp } },
          [path.join(home, "other")]: { mcpServers: { unrelated: lamp } },
        },
      }),
    );
    yield* fs.writeFileString(
      path.join(root, ".mcp.json"),
      JSON.stringify({ mcpServers: { lamp } }),
    );
    yield* fs.writeFileString(
      path.join(root, ".codex", "config.toml"),
      '[mcp_servers.notes]\nurl="https://private.example/mcp"\nenabled=false',
    );
    const inventory = yield* AgentMcpServers.AgentMcpServers;
    const read = (cwd?: string) =>
      inventory
        .list(cwd)
        .pipe(
          Effect.provideService(HostProcess.HomeDirectory, home),
          Effect.provideService(HostProcess.Environment, {}),
          Effect.map(AgentMcpServers.clientInventory),
        );
    const selected = yield* read(root);
    assert.deepStrictEqual(
      selected.servers.map((server) => server.name),
      ["lamp", "notes"],
    );
    assert.deepStrictEqual(
      selected.servers[0]?.sources.map((source) => source.file),
      ["~/.claude.json", "~/notebook/.mcp.json"],
    );
    assert.deepStrictEqual(selected.servers[1]?.sources, [
      {
        agent: "Codex",
        driver: ProviderDriverKind.make("codex"),
        file: "~/notebook/.codex/config.toml",
        project: "~/notebook",
        disabled: true,
      },
    ]);
    assert.notMatch(JSON.stringify(selected), /private-command|private-argument|private\.example/);
    assert.deepStrictEqual(
      (yield* read()).servers.map((server) => server.name),
      ["lamp", "unrelated"],
    );
  }).pipe(
    Effect.scoped,
    Effect.provide(AgentMcpServers.layer.pipe(Layer.provideMerge(NodeServices.layer))),
  ),
);
