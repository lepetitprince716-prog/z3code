// @effect-diagnostics nodeBuiltinImport:off globalConsole:off globalTimers:off - Standalone check of the built server.
// Checks the built server in dist/ (run `vp run build` first). The network guard must refuse the
// ACP tool call's connection before any name lookup, and a real start, which runs inline worker
// threads, must reach readiness with the guard's source carried into them.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeHttp from "node:http";
import * as NodeNet from "node:net";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

const bin = NodePath.join(import.meta.dirname, "../dist/bin.mjs");
const work = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "built-guard-"));
// Even a loopback proxy would let an unlisted destination escape the socket guard.
let connections = 0;
const proxy = NodeNet.createServer((socket) => {
  connections++;
  socket.destroy();
});
const proxyAddress = await new Promise<string>((resolve) => {
  proxy.listen(0, "127.0.0.1", () => {
    const { port } = proxy.address() as NodeNet.AddressInfo;
    resolve(`http://127.0.0.1:${port}`);
  });
});
const env = {
  PATH: [NodePath.dirname(process.execPath), "/usr/bin", "/bin"].join(NodePath.delimiter),
  HOME: work,
  TMPDIR: work,
  NODE_USE_ENV_PROXY: "1",
  HTTP_PROXY: proxyAddress,
  HTTPS_PROXY: proxyAddress,
  OTEL_EXPORTER_OTLP_ENDPOINT: proxyAddress,
};

const fail = (message: string): never => {
  // The bundle is minified: a stack trace quotes whole lines of it.
  console.error(`check-built-network-guard: ${message.slice(-2_000)}`);
  process.exit(1);
};

// Records and refuses every lookup that reaches the resolver, so none can leave the machine.
const lookups = NodePath.join(work, "lookups.txt");
const preload = NodePath.join(work, "refuse-lookups.mjs");
NodeFS.writeFileSync(
  preload,
  `import dns from "node:dns";
import fs from "node:fs";
dns.lookup = (hostname, ...rest) => {
  fs.appendFileSync(${JSON.stringify(lookups)}, hostname + "\\n");
  process.nextTick(rest.at(-1), Object.assign(new Error("lookup refused"), { code: "ENOTFOUND" }));
  return {};
};
`,
);

const call = await new Promise<string>((resolve) => {
  NodeChildProcess.execFile(
    process.execPath,
    ["--import", preload, bin, "acp-mcp-call", "any_tool", "{}"],
    {
      env: {
        ...env,
        Z3CODE_ACP_MCP_ENDPOINT: "http://x.invalid/mcp",
        Z3CODE_ACP_MCP_AUTHORIZATION: "x",
      },
      encoding: "utf8",
      timeout: 60_000,
    },
    (_, stdout, stderr) => resolve(stdout + stderr),
  );
});
if (!call.includes("ERR_NETWORK_REFUSED")) {
  fail(`acp-mcp-call did not fail with the guard's code:\n${call}`);
}
if (NodeFS.existsSync(lookups)) {
  fail(`acp-mcp-call resolved names: ${NodeFS.readFileSync(lookups, "utf8").trim()}`);
}

const port = await new Promise<number>((resolve) => {
  const probe = NodeNet.createServer().listen(0, "127.0.0.1", () => {
    const { port } = probe.address() as NodeNet.AddressInfo;
    probe.close(() => resolve(port));
  });
});
const server = NodeChildProcess.spawn(
  process.execPath,
  [bin, "serve", "--base-dir", NodePath.join(work, "state"), "--port", String(port)],
  { env, stdio: ["ignore", "pipe", "pipe"] },
);
const exited = new Promise((resolve) => server.once("exit", resolve));
let output = "";
const ready = await new Promise<boolean>((resolve) => {
  const timer = setTimeout(() => resolve(false), 120_000);
  const onData = (chunk: Buffer) => {
    output += chunk.toString();
    if (output.includes(`127.0.0.1:${port}`)) {
      clearTimeout(timer);
      resolve(true);
    }
  };
  server.stdout.on("data", onData);
  server.stderr.on("data", onData);
  server.once("exit", () => {
    clearTimeout(timer);
    resolve(false);
  });
});
// An agent of its own, so a proxy named in this shell's environment is not used.
const answered =
  ready &&
  (await new Promise<boolean>((resolve) =>
    NodeHttp.get(
      { host: "127.0.0.1", port, path: "/.well-known/t3/environment", agent: new NodeHttp.Agent() },
      (response) => {
        response.resume();
        resolve(response.statusCode === 200);
      },
    ).on("error", () => resolve(false)),
  ));
// Stops only the process this script started.
server.kill("SIGTERM");
await exited;
await new Promise<void>((resolve) => proxy.close(() => resolve()));
if (connections !== 0) fail(`the inherited proxy received ${connections} connections`);
if (!ready || !answered) fail(`the built server did not start (pid ${server.pid}):\n${output}`);
console.log(
  `check-built-network-guard: ok (acp-mcp-call refused, proxy unused, server pid ${server.pid} ready)`,
);
