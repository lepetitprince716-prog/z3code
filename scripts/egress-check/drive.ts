// @effect-diagnostics nodeBuiltinImport:off globalConsole:off globalTimers:off globalFetch:off - Drives the built server from outside, over its public HTTP and WebSocket contract only.
// Pair with two fresh servers. Run a local worktree turn and an idle minute, then dispatch a
// task and check its result and thin checkpoint. Only the namespace run uses a non-loopback
// link and probes an unconfigured private address.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeNet from "node:net";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeTimersPromises from "node:timers/promises";
import * as NodeUtil from "node:util";
import {
  AuthAccessTokenResult,
  AuthPairingCredentialResult,
  type ThreadId,
  AuthAccessTokenType,
  AuthEnvironmentBootstrapTokenType,
  AuthTokenExchangeGrantType,
  CommandId,
  ORCHESTRATION_PROTOCOL_HEADER,
  ORCHESTRATION_PROTOCOL_VERSION,
  ProjectId,
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerNetworkDiagnosticsResult,
  WsRpcGroup,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import { RpcClient, RpcSerialization } from "effect/rpc";
import { Socket } from "effect/socket";

const ROOT = NodePath.resolve(import.meta.dirname, "../..");
const SERVER_BIN = NodePath.join(ROOT, "apps/server/dist/bin.mjs");
const REPLAY_AGENT = NodePath.join(ROOT, "apps/server/scripts/dev-replay-agent.ts");
const WORKSTATION_AGENT = NodePath.join(ROOT, "apps/server/scripts/workstation-replay-agent.ts");
const REPLAY_INSTANCE = ProviderInstanceId.make("replay");
const IDLE_SECONDS = 60;
const TERMINAL_RUN_STATUSES = ["completed", "interrupted", "failed", "cancelled", "rolled_back"];
const decodeAccessToken = Schema.decodeUnknownSync(AuthAccessTokenResult);
const decodeCredential = Schema.decodeUnknownSync(
  Schema.Struct({ credential: AuthPairingCredentialResult.fields.credential }),
);
const decodeTicket = Schema.decodeUnknownSync(Schema.Struct({ ticket: Schema.String }));

interface DriveStep {
  readonly name: string;
  ok: boolean;
  error?: string;
}

export interface DriveResult {
  readonly steps: ReadonlyArray<DriveStep>;
  readonly serverLog: string;
  readonly refusals?: ServerNetworkDiagnosticsResult["refusals"];
  /** `stopped` is whether the driver had sent SIGTERM when the server exited. */
  readonly exit?: {
    readonly code: number | null;
    readonly signal: string | null;
    readonly stopped: boolean;
  };
}

const formatError = (error: unknown) =>
  error instanceof Error && error.message.length > 0
    ? error.message
    : NodeUtil.inspect(error, { depth: 4 });

/** Rejects with "<what> timed out after N s" when `promise` takes longer. */
export const withDeadline = async <A>(promise: Promise<A>, seconds: number, what: string) => {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`${what} timed out after ${seconds} s`)),
          seconds * 1000,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
};

const freePort = () =>
  new Promise<number>((resolve) => {
    const probe = NodeNet.createServer().listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as NodeNet.AddressInfo;
      probe.close(() => resolve(port));
    });
  });
const decodeTrace = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({ event: Schema.String, argv: Schema.optional(Schema.Array(Schema.String)) }),
  ),
);

function checkThinTurn(trace: string, cwd: string, cardId: string) {
  const starts = NodeFS.readFileSync(trace, "utf8")
    .trim()
    .split("\n")
    .map((line) => decodeTrace(line))
    .flatMap((event) => (event.event === "start" && event.argv ? [event.argv.slice(1)] : []));
  if (!starts.some((args) => args.includes("add") && args.includes("-u"))) {
    throw new Error("No tracked checkpoint appeared in Git's trace.");
  }
  for (const args of starts) {
    if (
      args.includes("clean") ||
      (args.includes("ls-files") && (args.includes("--others") || args.includes("-o"))) ||
      (args.includes("status") &&
        !args.includes("--untracked-files=no") &&
        !args.includes("-uno")) ||
      (args.includes("add") && !args.includes("-u") && !args.includes("-h"))
    )
      throw new Error(`Thin mode ran git ${args.join(" ")}`);
  }
  const bytes = NodeFS.readFileSync(NodePath.join(cwd, "untracked.data"), "utf8");
  if (bytes !== `Local only: ${cardId}\n`) throw new Error("The agent's untracked file changed.");
  const hash = NodeChildProcess.execFileSync("git", ["hash-object", "--stdin"], {
    cwd,
    input: bytes,
    encoding: "utf8",
  }).trim();
  const probe = NodeChildProcess.spawnSync("git", ["cat-file", "-e", hash], { cwd, stdio: "pipe" });
  if (probe.status !== 1)
    throw new Error(
      `Expected the untracked object to be absent, git cat-file exited ${probe.status}.`,
    );
}

function checkPrivateAddress(work: string, serverEnv: Readonly<Record<string, string>>) {
  // Generate a fresh RFC 4193 prefix inside the namespace. It must never match a saved link.
  const id = NodeCrypto.randomBytes(5).toString("hex");
  const address = `fd${id.slice(0, 2)}:${id.slice(2, 6)}:${id.slice(6)}::1`;
  const probe = NodeChildProcess.spawnSync(
    process.execPath,
    [SERVER_BIN, "acp-mcp-call", "noop", "{}"],
    {
      cwd: work,
      env: {
        ...serverEnv,
        Z3CODE_ACP_MCP_ENDPOINT: `http://[${address}]/mcp`,
        Z3CODE_ACP_MCP_AUTHORIZATION: "unused",
      },
      timeout: 15_000,
      encoding: "utf8",
    },
  );
  if (probe.status === 0 || !probe.stderr?.includes("ERR_NETWORK_REFUSED")) {
    throw new Error("The built guard did not refuse the unconfigured private address.");
  }
}

/**
 * `serverEnv` is added to the server's environment and so reaches every program it starts; the
 * driver's own requests do not use it.
 */
export const drive = async (options: {
  readonly work: string;
  readonly namespace?: boolean;
  readonly serverEnv?: Readonly<Record<string, string>>;
}): Promise<DriveResult> => {
  const steps: Array<DriveStep> = [];
  const step = async <A>(name: string, seconds: number, run: () => Promise<A>): Promise<A> => {
    const entry: DriveStep = { name, ok: false };
    steps.push(entry);
    console.log(`egress-check: ${name}`);
    try {
      const value = await withDeadline(run(), seconds, "the step");
      entry.ok = true;
      return value;
    } catch (error) {
      entry.error = formatError(error);
      throw error;
    }
  };

  const scope = Scope.makeUnsafe();
  const serverLog = NodePath.join(options.work, "server.log");
  const trace = NodePath.join(options.work, "git-trace.jsonl");
  const stops: Array<() => Promise<DriveResult["exit"]>> = [];
  NodeFS.mkdirSync(options.work, { recursive: true });
  NodeFS.writeFileSync(serverLog, "");
  const openStation = async (recipient: boolean) => {
    const work = recipient ? NodePath.join(options.work, "recipient") : options.work;
    const home = NodePath.join(work, "home");
    const project = NodePath.join(work, "project");
    NodeFS.mkdirSync(home, { recursive: true });
    NodeFS.mkdirSync(project, { recursive: true });
    // A user's git has an identity. Without one, git looks up the machine's own name to make one up.
    NodeFS.writeFileSync(
      NodePath.join(home, ".gitconfig"),
      "[user]\n\tname = Egress Check\n\temail = egress-check@example.com\n",
    );
    NodeFS.writeFileSync(NodePath.join(project, "README.md"), "Egress check\n");
    const git = (...args: Array<string>) =>
      NodeChildProcess.execFileSync("git", args, {
        cwd: project,
        env: { ...process.env, HOME: home },
        stdio: "pipe",
      });
    git("init", "-q", "-b", "main");
    git("add", "README.md");
    git("commit", "-qm", "Initial commit");

    const port = await freePort();
    const origin = `http://127.0.0.1:${port}`;
    // Only the recipient listens beyond loopback, and only inside the isolated namespace.
    const server = NodeChildProcess.spawn(
      process.execPath,
      [
        SERVER_BIN,
        "serve",
        "--base-dir",
        NodePath.join(work, "state"),
        "--port",
        `${port}`,
        ...(recipient && options.namespace ? ["--host", "0.0.0.0"] : []),
      ],
      {
        cwd: work,
        env: {
          PATH: [NodePath.dirname(process.execPath), "/usr/bin", "/bin"].join(NodePath.delimiter),
          HOME: home,
          TMPDIR: work,
          ...options.serverEnv,
          ...(recipient ? { GIT_TRACE2_EVENT: trace } : {}),
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    let stopped = false;
    const exited = new Promise<NonNullable<DriveResult["exit"]>>((resolve) =>
      server.once("exit", (code, signal) => resolve({ code, signal, stopped })),
    );
    let output = "";
    const token = new Promise<string>((resolve, reject) => {
      const onData = (chunk: Buffer) => {
        NodeFS.appendFileSync(serverLog, chunk);
        output += chunk.toString();
        const match = /^Pairing code: (\S+)\r?\n/m.exec(output);
        if (match?.[1]) resolve(match[1]);
      };
      server.stdout.on("data", onData);
      server.stderr.on("data", onData);
      void exited.then(({ code, signal }) =>
        reject(new Error(`the server exited before it was ready (code ${code}, signal ${signal})`)),
      );
    });
    stops.push(async () => {
      if (server.exitCode !== null || server.signalCode !== null) return exited;
      return step("stop the server", 15, () => {
        stopped = true;
        server.kill("SIGTERM");
        return exited;
      }).catch(() => {
        server.kill("SIGKILL");
        return undefined;
      });
    });
    const pairingToken = await step("start the built server", 30, () => token);

    const accessToken = await step("exchange the pairing token for a session", 10, async () => {
      const response = await fetch(`${origin}/oauth/token`, {
        method: "POST",
        body: new URLSearchParams({
          grant_type: AuthTokenExchangeGrantType,
          subject_token: pairingToken,
          subject_token_type: AuthEnvironmentBootstrapTokenType,
          requested_token_type: AuthAccessTokenType,
        }),
      });
      if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);
      return decodeAccessToken(await response.json()).access_token;
    });
    const headers = {
      Authorization: `Bearer ${accessToken}`,
      [ORCHESTRATION_PROTOCOL_HEADER]: `${ORCHESTRATION_PROTOCOL_VERSION}`,
    };

    const client = await step("open the WebSocket RPC connection", 10, async () => {
      const response = await fetch(`${origin}/api/auth/websocket-ticket/rpc`, {
        method: "POST",
        headers,
      });
      if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);
      const { ticket } = decodeTicket(await response.json());
      const protocol = RpcClient.layerProtocolSocket().pipe(
        Layer.provide(
          Socket.layerWebSocket(
            `${origin.replace("http:", "ws:")}/ws?orchestrationProtocol=${ORCHESTRATION_PROTOCOL_VERSION}&wsTicket=${encodeURIComponent(ticket)}`,
          ),
        ),
        Layer.provide(Socket.layerWebSocketConstructorGlobal),
        Layer.provide(RpcSerialization.layerJson),
      );
      return Effect.runPromise(
        Layer.buildWithScope(protocol, scope).pipe(
          Effect.flatMap((context) =>
            RpcClient.make(WsRpcGroup).pipe(
              Effect.provideContext(context),
              Effect.provideService(Scope.Scope, scope),
            ),
          ),
        ),
      );
    });

    await step("register the replay provider", 10, () =>
      Effect.runPromise(
        client["server.updateSettings"]({
          patch: { linkedEnvironmentsEnabled: true, ...(recipient ? { thinMode: true } : {}) },
          providerInstanceMutation: {
            operation: "upsert",
            instanceId: REPLAY_INSTANCE,
            instance: {
              driver: ProviderDriverKind.make("acpRegistry"),
              displayName: "Replay",
              enabled: true,
              config: {
                commandPath: process.execPath,
                commandArgs: [recipient ? WORKSTATION_AGENT : REPLAY_AGENT],
              },
            },
          },
        }),
      ),
    );

    const projectId = ProjectId.make(NodeCrypto.randomUUID());
    await step("create a project", 10, async () => {
      const response = await fetch(`${origin}/api/projects/mutate`, {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "project.create",
          commandId: CommandId.make(NodeCrypto.randomUUID()),
          projectId,
          title: "Egress check",
          workspaceRoot: project,
        }),
      });
      if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);
    });

    return { project, projectId, port, origin, headers, client };
  };
  type Client = Awaited<ReturnType<typeof openStation>>["client"];
  const observe = (client: Client, threadId: ThreadId) =>
    client["orchestration.subscribeThread"]({ threadId }).pipe(
      Stream.mapEffect((item) =>
        item.kind === "snapshot"
          ? Effect.succeed(item.projection)
          : client["orchestration.getThreadProjection"]({ threadId }),
      ),
    );
  const completedTurn = async (client: Client, threadId: ThreadId) => {
    const [projection] = await Effect.runPromise(
      observe(client, threadId).pipe(
        Stream.filter(
          (projection) =>
            projection.runs.length > 0 &&
            projection.runs.every((run) => TERMINAL_RUN_STATUSES.includes(run.status)),
        ),
        Stream.take(1),
        Stream.runCollect,
      ),
    );
    if (!projection) throw new Error("the thread stream ended before the turn finished");
    const unfinished = projection.runs.filter((run) => run.status !== "completed");
    if (unfinished.length > 0) {
      throw new Error(`runs ended as ${unfinished.map((run) => run.status).join(", ")}`);
    }

    return projection;
  };
  let refusals: DriveResult["refusals"];
  let exit: DriveResult["exit"];
  try {
    const { client, projectId } = await openStation(false);
    const { threadId } = await step("start a thread in a new worktree", 15, () =>
      Effect.runPromise(
        client["orchestration.launchThread"]({
          commandId: CommandId.make(NodeCrypto.randomUUID()),
          projectId,
          title: "Egress check",
          modelSelection: { instanceId: REPLAY_INSTANCE, model: "showcase" },
          runtimeMode: "full-access",
          interactionMode: "default",
          workspaceStrategy: { type: "worktree", baseRef: "main" },
          initialMessage: { text: "Show what you can do.", attachments: [] },
        }),
      ),
    );

    await step("run one turn with the replay provider", 30, async () => {
      const projection = await completedTurn(client, threadId);
      if (projection.thread.worktreePath === null) {
        throw new Error("the thread did not get a worktree");
      }
    });

    await step(`idle for ${IDLE_SECONDS} s`, IDLE_SECONDS + 5, () =>
      NodeTimersPromises.setTimeout(IDLE_SECONDS * 1000),
    );

    const peer = await openStation(true);
    const link = await step("link the two workstations", 20, async () => {
      const response = await fetch(`${peer.origin}/api/auth/pairing-token`, {
        method: "POST",
        headers: { ...peer.headers, "Content-Type": "application/json" },
        body: JSON.stringify({ purpose: "peer-link", access: "full-access" }),
      });
      if (!response.ok) throw new Error(`Could not issue a task link code: ${response.status}`);
      const { credential } = decodeCredential(await response.json());
      const url = options.namespace ? `http://192.0.2.1:${peer.port}` : peer.origin;
      const result = await Effect.runPromise(
        client["peerLinks.link"]({ url, pairingCode: credential, access: "full-access" }),
      );
      if (!result.urls.includes(url))
        throw new Error("The link did not retain the chosen address.");
      return result;
    });
    const cardId = NodeCrypto.randomUUID();
    await step("send a workstation dispatch", 30, () =>
      Effect.runPromise(
        client["peerLinks.decideHandoff"]({
          action: "send",
          threadId,
          cardId,
          content: {
            kind: "dispatch",
            to: {
              environmentId: link.environmentId,
              projectId: peer.projectId,
              providerInstanceId: REPLAY_INSTANCE,
              model: "showcase",
            },
            brief: { goal: "Check thin mode" },
            runtimeMode: "full-access",
          },
        }),
      ),
    );
    const targetThreadId = await step("read the result back on the sender", 60, async () => {
      const [handoff] = await Effect.runPromise(
        observe(client, threadId).pipe(
          Stream.map((projection) =>
            projection.turnItems.find(
              (item) => item.type === "workstation_handoff" && item.handoff.card.id === cardId,
            ),
          ),
          Stream.map((item) => (item?.type === "workstation_handoff" ? item.handoff : undefined)),
          Stream.filter((card) => card !== undefined && card.updates.length > 0),
          Stream.take(1),
          Stream.runCollect,
        ),
      );
      const result = handoff?.updates[0];
      if (
        !handoff?.targetThreadId ||
        result?.status !== "returned" ||
        result.note !== `Checked ${cardId}`
      ) {
        throw new Error("The sender did not receive the recipient's result.");
      }
      return handoff.targetThreadId;
    });
    await step("check the recipient's completed turn and thin checkpoint", 30, async () => {
      const projection = await completedTurn(peer.client, targetThreadId);
      checkThinTurn(trace, projection.thread.worktreePath ?? peer.project, cardId);
    });
    await step("check the recipient's network diagnostics", 10, async () => {
      const diagnostics = await Effect.runPromise(peer.client["server.getNetworkDiagnostics"]({}));
      if (diagnostics.refusals.total !== 0)
        throw new Error("The recipient recorded network refusals.");
    });
    if (options.namespace) {
      await step("reject a private address outside the link", 20, async () => {
        checkPrivateAddress(options.work, options.serverEnv ?? {});
      });
    }

    refusals = await step("read the guard's refusals", 10, async () => {
      const diagnostics = await Effect.runPromise(client["server.getNetworkDiagnostics"]({}));
      return diagnostics.refusals;
    });
  } catch (error) {
    if (steps.every((entry) => entry.ok)) {
      steps.push({ name: "set up workstations", ok: false, error: formatError(error) });
    }
  } finally {
    await Effect.runPromise(Scope.close(scope, Exit.void));
    for (const stop of stops.toReversed()) {
      exit = await stop();
      if (!exit?.stopped || (exit.code !== 0 && exit.code !== 130)) {
        steps.push({ name: "stop workstations", ok: false, error: "Unexpected server exit." });
      }
    }
  }
  return {
    steps,
    serverLog,
    ...(refusals ? { refusals } : {}),
    ...(exit ? { exit } : {}),
  };
};

// node drive.ts [--work <dir>] [--server-env <json>]; writes result.json into the work directory.
if (import.meta.main) {
  const { values } = NodeUtil.parseArgs({
    options: {
      namespace: { type: "boolean", default: false },
      work: { type: "string" },
      "server-env": { type: "string" },
    },
  });
  const work =
    values.work ?? NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "egress-check-drive-"));
  const result = await drive({
    work,
    namespace: values.namespace,
    ...(values["server-env"]
      ? { serverEnv: JSON.parse(values["server-env"]) as Record<string, string> }
      : {}),
  });
  NodeFS.writeFileSync(NodePath.join(work, "result.json"), JSON.stringify(result, null, 2));
  process.exitCode = result.steps.every((entry) => entry.ok) ? 0 : 1;
}
