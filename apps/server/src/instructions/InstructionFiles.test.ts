import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { ProjectId, ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts";
import type { ProviderInstance } from "@t3tools/provider-core/server/driver";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

import * as ServerConfig from "../config.ts";
import * as ProjectStore from "../orchestration-v2/ProjectStore.ts";
import * as ProviderInstanceRegistry from "../provider/ProviderInstanceRegistry.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as InstructionFiles from "./InstructionFiles.ts";

const projectId = ProjectId.make("project-1");
const instance = (driver: string, enabled: boolean) => ({
  driver: ProviderDriverKind.make(driver),
  enabled,
});

/** A home and a project in a scratch folder, with Claude, Codex and OpenCode enabled. */
const withWorkspace = <A, E>(
  body: (input: {
    readonly home: string;
    readonly root: string;
    readonly reports: Map<string, readonly string[]>;
    readonly files: InstructionFiles.InstructionFiles["Service"];
  }) => Effect.Effect<A, E, FileSystem.FileSystem | Path.Path>,
  options?: { readonly pi: boolean },
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const scratch = yield* fs.makeTempDirectoryScoped({ prefix: "z3code-instructions-" });
    const home = path.join(scratch, "home");
    const root = path.join(scratch, "work", "project");
    const reports = new Map<string, readonly string[]>();
    yield* fs.makeDirectory(path.join(root, ".git"), { recursive: true });
    yield* fs.makeDirectory(home, { recursive: true });
    const layer = InstructionFiles.layer.pipe(
      Layer.provide(
        Layer.mergeAll(
          ServerConfig.layerTest(scratch, path.join(scratch, "state")),
          ServerSettings.layerTest({
            providerInstances: {
              [ProviderInstanceId.make("claudeAgent")]: instance("claudeAgent", true),
              [ProviderInstanceId.make("codex")]: instance("codex", true),
              [ProviderInstanceId.make("opencode")]: instance("opencode", true),
              [ProviderInstanceId.make("antigravity")]: instance("antigravity", false),
              [ProviderInstanceId.make("pi")]: instance("pi", options?.pi ?? false),
            },
          }),
          Layer.mock(ProjectStore.ProjectStoreV2)({
            get: () => Effect.succeedSome({ workspaceRoot: root } as ProjectStore.ProjectRow),
          }),
          Layer.mock(ProviderInstanceRegistry.ProviderInstanceRegistry)({
            getInstance: (id) =>
              Effect.succeed(
                id === "codex"
                  ? ({
                      instructionSourcesForCwd: (cwd: string) => reports.get(cwd),
                    } as ProviderInstance)
                  : undefined,
              ),
          }),
        ),
      ),
    );
    const files = yield* InstructionFiles.InstructionFiles.pipe(Effect.provide(layer));
    return yield* body({ home, root, files, reports }).pipe(
      Effect.provideService(HostProcess.HomeDirectory, home),
      Effect.provideService(HostProcess.Environment, {}),
    );
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer));

const write = (file: string, text: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* fs.makeDirectory(path.dirname(file), { recursive: true });
    yield* fs.writeFileString(file, text);
  });

it.effect("compares the last session's instruction paths only for its own project and tool", () =>
  withWorkspace(({ home, root, files, reports }) =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const agents = path.join(home, ".codex", "AGENTS.md");
      const extra = path.join(home, "other.md");
      yield* write(agents, "Keep changes small.");
      yield* write(extra, "Not an editable file.");
      reports.set(root, [extra]);
      const overview = yield* files.list({ projectId });
      const codex = overview.tools.find((tool) => tool.instanceId === "codex");
      assert.deepStrictEqual(codex?.lastSessionFiles, ["~/other.md"]);
      assert.isFalse(overview.files.some((file) => file.path === "~/other.md"));
      assert.isTrue(
        overview.tools.every((tool) => tool === codex || tool.lastSessionFiles === undefined),
      );
      assert.isTrue(
        (yield* files.list({})).tools.every((tool) => tool.lastSessionFiles === undefined),
      );
      reports.set(root, [agents]);
      const matching = yield* files.list({ projectId });
      assert.isTrue(matching.tools.every((tool) => tool.lastSessionFiles === undefined));
      assert.isTrue(matching.tools.find((tool) => tool.instanceId === "codex")?.matchesLastSession);
      const local = path.join(root, "AGENTS.md");
      yield* write(local, "Run locally.");
      reports.set(root, [local, agents]);
      const reversed = (yield* files.list({ projectId })).tools.find(
        (tool) => tool.instanceId === "codex",
      );
      assert.deepStrictEqual(reversed?.lastSessionFiles, [
        local.replace(home, "~"),
        "~/.codex/AGENTS.md",
      ]);
      reports.set(root, []);
      const empty = yield* files.list({ projectId });
      assert.deepStrictEqual(
        empty.tools.find((tool) => tool.instanceId === "codex")?.lastSessionFiles,
        [],
      );
    }),
  ),
);

it.effect("lists what each tool receives, imports and fallbacks included", () =>
  withWorkspace(({ home, root, files }) =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      yield* write(path.join(home, ".claude", "CLAUDE.md"), "Claude user rules\n");
      yield* write(path.join(home, ".codex", "AGENTS.md"), "Codex user rules\n");
      yield* write(path.join(root, "AGENTS.md"), "Shared project rules\n");
      yield* write(path.join(root, "CLAUDE.md"), "@AGENTS.md\n\n`@not-an-import.md`\n");

      const overview = yield* files.list({ projectId });
      const byId = new Map(overview.files.map((file) => [file.id, file]));

      assert.deepStrictEqual(
        byId.get("project/AGENTS.md")?.tools.map(({ instanceId, via }) => [instanceId, via]),
        [
          ["claudeAgent", "import"],
          ["codex", "direct"],
          ["opencode", "direct"],
        ],
      );
      // OpenCode has no user file of its own, so it reads Claude's.
      assert.deepStrictEqual(
        byId.get("home/.claude/CLAUDE.md")?.tools.map(({ instanceId, via }) => [instanceId, via]),
        [
          ["claudeAgent", "direct"],
          ["opencode", "fallback"],
        ],
      );
      assert.isFalse(byId.get("home/.config/opencode/AGENTS.md")?.exists);

      const claude = overview.tools.find((tool) => tool.instanceId === "claudeAgent");
      assert.deepStrictEqual(
        claude?.loads.map(({ path: shown, via, depth }) => [shown, via, depth]),
        [
          ["~/.claude/CLAUDE.md", "direct", 0],
          [path.join(root, "CLAUDE.md"), "direct", 0],
          [path.join(root, "AGENTS.md"), "import", 1],
        ],
      );
      const codex = overview.tools.find((tool) => tool.instanceId === "codex");
      assert.deepStrictEqual(
        codex?.loads.map(({ path: shown, basis }) => [shown, basis]),
        [
          ["~/.codex/AGENTS.md", "confirmed"],
          [path.join(root, "AGENTS.md"), "confirmed"],
        ],
      );
      assert.isUndefined(overview.tools.find((tool) => tool.instanceId === "pi"));
    }),
  ),
);

it.effect("compares Pi's prompt files in their own scope and applies overrides per file", () =>
  withWorkspace(
    ({ home, root, files }) =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const agent = path.join(home, ".pi", "agent");
        yield* write(path.join(agent, "SYSTEM.md"), "Use short sentences.");
        yield* write(path.join(agent, "APPEND_SYSTEM.md"), "Keep local changes.");
        yield* write(path.join(agent, "AGENTS.md"), "Check the diff.");
        const user = yield* files.list({});
        assert.deepStrictEqual(
          user.tools.find((tool) => tool.instanceId === "pi")?.loads.map((load) => load.fileId),
          [
            "home/.pi/agent/SYSTEM.md",
            "home/.pi/agent/APPEND_SYSTEM.md",
            "home/.pi/agent/AGENTS.md",
          ],
        );

        yield* write(path.join(root, ".pi", "APPEND_SYSTEM.md"), "Use the project formatter.");
        yield* write(path.join(root, "AGENTS.md"), "Run the suite.");
        yield* write(path.join(root, "AGENTS.override.md"), "Run the focused test.");
        const project = yield* files.list({ projectId });
        assert.deepStrictEqual(
          project.tools.find((tool) => tool.instanceId === "pi")?.loads.map((load) => load.fileId),
          [
            "home/.pi/agent/SYSTEM.md",
            "project/.pi/APPEND_SYSTEM.md",
            "home/.pi/agent/AGENTS.md",
            "project/AGENTS.override.md",
          ],
        );
        const fileId = "project/.pi/APPEND_SYSTEM.md";
        assert.strictEqual(project.files.find((file) => file.id === fileId)?.scope, "project");
        const read = yield* files.read({ projectId, fileId });
        yield* files.write({
          projectId,
          fileId,
          content: "Run the formatter.",
          expectedHash: read.hash,
        });
        const global = yield* files.read({ fileId: "home/.pi/agent/APPEND_SYSTEM.md" });
        assert.strictEqual(global.content, "Keep local changes.");
      }),
    { pi: true },
  ),
);

it.effect("saves only over the version that was read, keeps it, and undoes the save", () =>
  withWorkspace(({ home, files }) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const file = path.join(home, ".codex", "AGENTS.md");
      yield* write(file, "first\n");
      const read = yield* files.read({ fileId: "home/.codex/AGENTS.md" });

      yield* fs.writeFileString(file, "changed elsewhere\n");
      const stale = yield* files
        .write({ fileId: "home/.codex/AGENTS.md", content: "mine\n", expectedHash: read.hash })
        .pipe(Effect.flip);
      assert.strictEqual(stale.reason, "changed");
      assert.strictEqual(yield* fs.readFileString(file), "changed elsewhere\n");

      const current = yield* files.read({ fileId: "home/.codex/AGENTS.md" });
      const saved = yield* files.write({
        fileId: "home/.codex/AGENTS.md",
        content: "mine\n",
        expectedHash: current.hash,
      });
      assert.strictEqual(yield* fs.readFileString(file), "mine\n");
      const listed = (yield* files.list({})).files.find(
        (entry) => entry.id === "home/.codex/AGENTS.md",
      );
      assert.isTrue(listed?.previous);

      yield* files.undo({ fileId: "home/.codex/AGENTS.md", expectedHash: saved.hash });
      assert.strictEqual(yield* fs.readFileString(file), "changed elsewhere\n");

      // A missing file is created only when the editor saw it missing.
      const created = yield* files.write({
        fileId: "home/.config/opencode/AGENTS.md",
        content: "new\n",
        expectedHash: null,
      });
      assert.isString(created.hash);
      assert.strictEqual(
        yield* fs.readFileString(path.join(home, ".config", "opencode", "AGENTS.md")),
        "new\n",
      );
    }),
  ),
);

it.effect("refuses ids it did not list and files that resolve outside their folder", () =>
  withWorkspace(({ home, root, files }) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      yield* write(path.join(home, ".ssh", "id_ed25519"), "secret\n");
      for (const fileId of [
        "home/.ssh/id_ed25519",
        "project/../../home/.ssh/id_ed25519",
        "tool/codex/../.ssh/id_ed25519",
      ]) {
        const refused = yield* files
          .write({ projectId, fileId, content: "x", expectedHash: null })
          .pipe(Effect.flip);
        assert.strictEqual(refused.reason, "unknown-file");
        const unread = yield* files.read({ projectId, fileId }).pipe(Effect.flip);
        assert.strictEqual(unread.reason, "unknown-file");
      }

      const outside = path.join(path.dirname(root), "elsewhere.md");
      yield* write(outside, "outside\n");
      yield* fs.symlink(outside, path.join(root, "CLAUDE.md"));
      const listed = (yield* files.list({ projectId })).files.find(
        (entry) => entry.id === "project/CLAUDE.md",
      );
      assert.isFalse(listed?.editable);
      const refused = yield* files
        .write({
          projectId,
          fileId: "project/CLAUDE.md",
          content: "x",
          expectedHash: listed?.hash ?? null,
        })
        .pipe(Effect.flip);
      assert.strictEqual(refused.reason, "not-editable");
      assert.strictEqual(yield* fs.readFileString(outside), "outside\n");
    }),
  ),
);

it.effect("finds one tool's style in what another tool receives", () =>
  withWorkspace(({ home, root, files }) =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const claudeVoice = "Answer like a cheerful fox who teases the user a little.";
      yield* write(path.join(home, ".claude", "settings.json"), `{ "outputStyle": "Fox" }`);
      yield* write(
        path.join(home, ".claude", "output-styles", "fox.md"),
        `---\nname: Fox\n---\n${claudeVoice}\n`,
      );
      const codexVoice = "Write every answer as terse bullet points without greetings.";
      yield* write(
        path.join(home, ".codex", "AGENTS.md"),
        `Rules.\n<!-- z3code:style -->\n${codexVoice}\n<!-- /z3code:style -->\n`,
      );
      // The project file all three tools read carries Claude's voice.
      yield* write(path.join(root, "AGENTS.md"), `Project rules.\n- ${claudeVoice}\n`);

      const overview = yield* files.list({ projectId });
      assert.deepStrictEqual(
        overview.leaks.map(({ from, reaches }) => ({ from, reaches })),
        [
          {
            from: ProviderInstanceId.make("claudeAgent"),
            reaches: [ProviderInstanceId.make("codex"), ProviderInstanceId.make("opencode")],
          },
        ],
      );
      const claude = overview.tools.find((tool) => tool.instanceId === "claudeAgent");
      assert.deepStrictEqual(claude?.style, {
        kind: "output-style",
        name: "Fox",
        fileId: "home/.claude/output-styles/fox.md",
      });
      const codexFile = overview.files.find((file) => file.id === "home/.codex/AGENTS.md");
      assert.isTrue(codexFile?.styleBlock);

      // Accepted once, it stays quiet until the style text changes.
      const [leak] = overview.leaks;
      assert.isDefined(leak);
      yield* files.acceptStyle({ projectId, from: leak.from, hash: leak.hash, accepted: true });
      assert.isTrue((yield* files.list({ projectId })).leaks[0]?.accepted);
      yield* write(
        path.join(home, ".claude", "output-styles", "fox.md"),
        `---\nname: Fox\n---\n${claudeVoice}\nEnd every answer with a small fox emoji.\n`,
      );
      assert.isFalse((yield* files.list({ projectId })).leaks[0]?.accepted);
    }),
  ),
);

it.effect("shares a file through an import line or a configuration entry, never a copy", () =>
  withWorkspace(({ home, root, files }) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      yield* write(path.join(root, "AGENTS.md"), "Shared project rules\n");
      yield* write(path.join(home, ".codex", "AGENTS.md"), "Codex user rules\n");

      yield* files.share({
        projectId,
        instanceId: ProviderInstanceId.make("claudeAgent"),
        fileId: "project/AGENTS.md",
      });
      // Sharing twice adds nothing.
      yield* files.share({
        projectId,
        instanceId: ProviderInstanceId.make("claudeAgent"),
        fileId: "project/AGENTS.md",
      });
      assert.strictEqual(yield* fs.readFileString(path.join(root, "CLAUDE.md")), "@AGENTS.md\n");

      yield* files.share({
        projectId,
        instanceId: ProviderInstanceId.make("opencode"),
        fileId: "home/.codex/AGENTS.md",
      });
      const config = JSON.parse(
        yield* fs.readFileString(path.join(home, ".config", "opencode", "opencode.json")),
      );
      assert.deepStrictEqual(config.instructions, [path.join(home, ".codex", "AGENTS.md")]);

      const overview = yield* files.list({ projectId });
      const opencode = overview.tools.find((tool) => tool.instanceId === "opencode");
      assert.isTrue(
        opencode?.loads.some((load) => load.path === "~/.codex/AGENTS.md" && load.via === "import"),
      );
      const refused = yield* files
        .share({
          projectId,
          instanceId: ProviderInstanceId.make("codex"),
          fileId: "home/.claude/CLAUDE.md",
        })
        .pipe(Effect.flip);
      assert.strictEqual(refused.reason, "unknown-file");
      const noInclude = yield* files
        .share({
          projectId,
          instanceId: ProviderInstanceId.make("codex"),
          fileId: "project/CLAUDE.md",
        })
        .pipe(Effect.flip);
      assert.strictEqual(noInclude.reason, "cannot-include");
    }),
  ),
);
