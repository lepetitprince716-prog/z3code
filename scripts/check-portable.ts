// @effect-diagnostics nodeBuiltinImport:off globalConsole:off globalTimers:off globalFetch:off - Uses an unpacked archive from outside, as a new user would.
// Unpack a portable archive into an empty directory and run it from there with an empty home:
// file search and a terminal, pairing, the web client, one replay turn, and the same thread
// after a restart.
import * as NodeAssert from "node:assert/strict";
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeNet from "node:net";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import {
  AuthAccessTokenType,
  AuthEnvironmentBootstrapTokenType,
  AuthTokenExchangeGrantType,
} from "@t3tools/contracts";

const REPLAY_AGENT = NodePath.resolve(
  import.meta.dirname,
  "../apps/server/scripts/dev-replay-agent.ts",
);
const PROMPT = "Check the portable build";
const REPLY = "first fixture turn complete";
// oxlint-disable-next-line t3code/no-global-process-runtime -- This standalone script has no Effect runtime.
const windows = process.platform === "win32";
const STEP_TIMEOUT_MS = 60_000;

const NATIVE_CHECK = `
  import * as assert from "node:assert/strict";
  import { FileFinder } from "@ff-labs/fff-node";
  import pty from "node-pty";
  const project = process.argv[1];
  const created = FileFinder.create({ basePath: project });
  assert.ok(created.ok);
  await created.value.waitForScan(5000);
  const found = created.value.grep("portable sample", { mode: "plain" });
  assert.ok(found.ok && found.value.items.some((file) => file.relativePath === "README.md"));
  created.value.destroy();
  const [shell, flags] = process.platform === "win32" ? ["cmd.exe", ["/d", "/c"]] : ["/bin/sh", ["-c"]];
  const terminal = pty.spawn(shell, [...flags, "echo terminal-ready"], { cwd: project });
  let text = "";
  terminal.onData((data) => { text += data; });
  const { exitCode } = await new Promise((resolve) => terminal.onExit(resolve));
  assert.equal(exitCode, 0);
  assert.match(text, /terminal-ready/);
`;

async function freePort() {
  const probe = NodeNet.createServer();
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const { port } = probe.address() as NodeNet.AddressInfo;
  probe.close();
  return port;
}

async function checkPortable(archive: string) {
  const name = NodePath.basename(archive, ".tar.gz");
  const hash = NodeCrypto.hash("sha256", NodeFS.readFileSync(archive));
  NodeAssert.equal(
    NodeFS.readFileSync(`${archive}.sha256`, "utf8"),
    `${hash}  ${NodePath.basename(archive)}\n`,
  );

  const work = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "portable-check-"));
  // Windows keeps the files of the stopped server's helper processes locked for a moment.
  using _temp = {
    [Symbol.dispose]: () =>
      NodeFS.rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }),
  };
  const home = NodePath.join(work, "home");
  const state = NodePath.join(work, "state");
  const project = NodePath.join(work, "project");
  const root = NodePath.join(work, name);
  const node = NodePath.join(root, windows ? "bin/node.exe" : "bin/node");
  // Windows starts a .cmd file through a shell, and stopping that shell would leave the server up.
  const [program, ...prefix] = windows
    ? [node, NodePath.join(root, "dist/bin.mjs")]
    : [NodePath.join(root, "z3code")];
  const env = {
    ...(windows ? process.env : { PATH: "/usr/bin:/bin:/usr/sbin:/sbin" }),
    HOME: home,
    USERPROFILE: home,
    TMPDIR: work,
    Z3CODE_HOME: state,
  };
  const run = (command: string, args: ReadonlyArray<string>, step: string, cwd = work) => {
    const result = NodeChildProcess.spawnSync(command, args, {
      cwd,
      env,
      encoding: "utf8",
      timeout: STEP_TIMEOUT_MS,
      killSignal: "SIGKILL",
    });
    const reason = result.error?.message ?? `exit code ${result.status}`;
    NodeAssert.equal(result.status, 0, `${step}: ${reason}\n${result.stdout}\n${result.stderr}`);
    return result.stdout.trim();
  };
  const z3code = (step: string, ...args: ReadonlyArray<string>) =>
    run(program, [...prefix, ...args], step);

  for (const directory of [home, project, NodePath.join(state, "userdata")]) {
    NodeFS.mkdirSync(directory, { recursive: true });
  }
  NodeFS.writeFileSync(
    NodePath.join(home, ".gitconfig"),
    "[user]\n\tname = Portable Check\n\temail = portable-check@example.com\n",
  );
  NodeFS.writeFileSync(NodePath.join(project, "README.md"), "A portable sample\n");
  run("git", ["init", "-q", "-b", "main"], "git init", project);
  run("git", ["add", "README.md"], "git add", project);
  run("git", ["commit", "-qm", "Initial commit"], "git commit", project);
  NodeFS.writeFileSync(
    NodePath.join(state, "userdata/settings.json"),
    JSON.stringify({
      providerInstances: {
        replay: {
          driver: "acpRegistry",
          displayName: "Replay (dev)",
          enabled: true,
          config: {
            commandPath: process.execPath,
            commandArgs: [REPLAY_AGENT],
            customModels: [{ slug: "multi-turn", name: "Multi turn" }],
          },
        },
      },
    }),
  );

  run("tar", ["-xzf", archive, "-C", work], "unpack the archive");
  const version = windows
    ? run("cmd.exe", ["/d", "/c", "z3code.cmd", "--version"], "z3code.cmd --version", root)
    : z3code("z3code --version", "--version");
  NodeAssert.ok(name.startsWith(version.replace(" ", "-")), version);
  run(
    node,
    ["--no-global-search-paths", "--input-type=module", "-e", NATIVE_CHECK, project],
    "file search and a terminal",
    root,
  );
  console.log(`${version}: file search and terminal work`);

  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const withServer = async (use: () => void) => {
    const server = NodeChildProcess.spawn(program, [...prefix, "serve", "--port", `${port}`], {
      cwd: work,
      env,
      stdio: ["ignore", "pipe", "inherit"],
    });
    const exited = new Promise((resolve) => server.once("exit", resolve));
    const deadline = setTimeout(() => {
      const error = new Error("z3code serve: not finished after 120 seconds");
      console.error(error.message);
      server.kill("SIGKILL");
      server.stdout.destroy(error);
    }, 120_000);
    try {
      let output = "";
      let token: string | undefined;
      for await (const chunk of server.stdout.iterator({ destroyOnReturn: false })) {
        output += String(chunk);
        token = /^Pairing code: (\S+)\r?\n/m.exec(output)?.[1];
        if (token) break;
      }
      server.stdout.resume();
      NodeAssert.ok(token, "The server ended before it was ready.");
      const exchange = await fetch(`${origin}/oauth/token`, {
        method: "POST",
        body: new URLSearchParams({
          grant_type: AuthTokenExchangeGrantType,
          subject_token: token,
          subject_token_type: AuthEnvironmentBootstrapTokenType,
          requested_token_type: AuthAccessTokenType,
        }),
      });
      NodeAssert.equal(exchange.status, 200);
      const page = await (await fetch(origin)).text();
      const script = /<script[^>]+src="(\/assets\/[^"]+\.js)"/.exec(page)?.[1];
      const bundle = await fetch(`${origin}${script}`);
      NodeAssert.equal(bundle.status, 200);
      NodeAssert.match(bundle.headers.get("cache-control") ?? "", /immutable/);
      use();
    } finally {
      server.kill();
      await exited;
      clearTimeout(deadline);
    }
  };

  let threadId = "";
  await withServer(() => {
    z3code("z3code project add", "project", "add", project);
    const start = ["thread", "start", "--provider", "replay", "--model", "multi-turn"];
    const turn = JSON.parse(
      z3code("z3code thread start", ...start, "--wait", "--json", project, PROMPT),
    );
    NodeAssert.equal(turn.reply, REPLY);
    threadId = turn.threadId;
  });
  console.log("pairing, the web client and one turn work");
  await withServer(() => {
    const { messages } = JSON.parse(
      z3code("z3code thread show", "thread", "show", "--json", threadId),
    );
    NodeAssert.deepEqual(
      messages.map((message: { readonly text: string }) => message.text),
      [PROMPT, REPLY],
    );
  });
  console.log("the thread is still there after a restart");
}

const archives = NodeFS.globSync(process.argv[2] ?? "build/portable/*.tar.gz");
NodeAssert.equal(archives.length, 1, `Expected one archive, found ${archives.length}.`);
await checkPortable(NodePath.resolve(archives[0]!));
