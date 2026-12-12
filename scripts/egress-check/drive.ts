// @effect-diagnostics nodeBuiltinImport:off globalConsole:off globalTimers:off globalFetch:off - Drives the built server from outside, over its public HTTP and WebSocket contract only.
// Starts apps/server/dist/bin.mjs (run `vp run build` first) with a fresh home and data
// directory, pairs with the token its banner prints, registers the replay agent, creates a
// project, starts a thread in a new worktree, runs one turn, idles for a minute, reads the
// guard's refusals and stops the server. The egress check runs it inside its namespace;
// `run.ts --no-namespace` runs it alone.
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
const REPLAY_INSTANCE = ProviderInstanceId.make("replay");
const IDLE_SECONDS = 60;
const TERMINAL_RUN_STATUSES = ["completed", "interrupted", "failed", "cancelled", "rolled_back"];
const decodeAccessToken = Schema.decodeUnknownSync(AuthAccessTokenResult);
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

/**
 * `serverEnv` is added to the server's environment and so reaches every program it starts; the
 * driver's own requests do not use it.
 */
export const drive = async (options: {
  readonly work: string;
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

  const home = NodePath.join(options.work, "home");
  const project = NodePath.join(options.work, "project");
  const serverLog = NodePath.join(options.work, "server.log");
  NodeFS.mkdirSync(home, { recursive: true });
  NodeFS.mkdirSync(project, { recursive: true });
  NodeFS.writeFileSync(serverLog, "");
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
  // No --host and no --lan: the server listens on loopback only.
  const server = NodeChildProcess.spawn(
    process.execPath,
    [SERVER_BIN, "serve", "--base-dir", NodePath.join(options.work, "state"), "--port", `${port}`],
    {
      cwd: options.work,
      env: {
        PATH: [NodePath.dirname(process.execPath), "/usr/bin", "/bin"].join(NodePath.delimiter),
        HOME: home,
        TMPDIR: options.work,
        ...options.serverEnv,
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
      const match = /^Token: (\S+)\r?\n/m.exec(output);
      if (match?.[1]) resolve(match[1]);
    };
    server.stdout.on("data", onData);
    server.stderr.on("data", onData);
    void exited.then(({ code, signal }) =>
      reject(new Error(`the server exited before it was ready (code ${code}, signal ${signal})`)),
    );
  });

  let refusals: DriveResult["refusals"];
  let exit: DriveResult["exit"];
  const scope = Scope.makeUnsafe();
  try {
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
          patch: {},
          providerInstanceMutation: {
            operation: "upsert",
            instanceId: REPLAY_INSTANCE,
            instance: {
              driver: ProviderDriverKind.make("acpRegistry"),
              displayName: "Replay",
              enabled: true,
              config: { commandPath: process.execPath, commandArgs: [REPLAY_AGENT] },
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
      const [projection] = await Effect.runPromise(
        client["orchestration.subscribeThread"]({ threadId }).pipe(
          Stream.mapEffect((item) =>
            item.kind === "snapshot"
              ? Effect.succeed(item.projection)
              : client["orchestration.getThreadProjection"]({ threadId }),
          ),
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
      if (projection.thread.worktreePath === null) {
        throw new Error("the thread did not get a worktree");
      }
    });

    await step(`idle for ${IDLE_SECONDS} s`, IDLE_SECONDS + 5, () =>
      NodeTimersPromises.setTimeout(IDLE_SECONDS * 1000),
    );

    refusals = await step("read the guard's refusals", 10, async () => {
      const diagnostics = await Effect.runPromise(client["server.getNetworkDiagnostics"]({}));
      return diagnostics.refusals;
    });
  } catch {
    // The failed step holds the error; the server still gets stopped below.
  } finally {
    await Effect.runPromise(Scope.close(scope, Exit.void));
    if (server.exitCode === null && server.signalCode === null) {
      exit = await step("stop the server", 15, () => {
        stopped = true;
        server.kill("SIGTERM");
        return exited;
      }).catch(() => {
        server.kill("SIGKILL");
        return undefined;
      });
    } else {
      exit = await exited;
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
    options: { work: { type: "string" }, "server-env": { type: "string" } },
  });
  const work =
    values.work ?? NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "egress-check-drive-"));
  const result = await drive({
    work,
    ...(values["server-env"]
      ? { serverEnv: JSON.parse(values["server-env"]) as Record<string, string> }
      : {}),
  });
  NodeFS.writeFileSync(NodePath.join(work, "result.json"), JSON.stringify(result, null, 2));
  process.exitCode = result.steps.every((entry) => entry.ok) ? 0 : 1;
}
