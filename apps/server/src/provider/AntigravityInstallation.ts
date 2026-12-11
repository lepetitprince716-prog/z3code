import { collectUint8StreamText } from "@t3tools/provider-core/server/collectStreamText";
import { expandHomePath } from "@t3tools/provider-core/server/pathExpansion";
import * as ModelManifest from "./ModelManifest.ts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { resolveCommandPath, resolveSpawnCommand } from "@t3tools/shared/shell";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
// @effect-diagnostics-next-line nodeBuiltinImport:off -- Keep local probe cache keys compatible with the synchronous SHA-256 fingerprint.
import * as NodeCrypto from "node:crypto";
import * as ServerConfig from "../config.ts";
import { antigravityServesT3Code } from "./acp/AntigravityAcpSupport.ts";
import { ProviderDriverKind, type ServerProviderCompatibilityAdvisory } from "@t3tools/contracts";
import {
  isLauncherExecutable,
  localBinaryFingerprint,
  makeLocalBinaryProbeCache,
} from "./localBinaryProbe.ts";

const DRIVER = ProviderDriverKind.make("antigravity");
const PROBE_MAX_OUTPUT_BYTES = 16 * 1024;

export class AntigravityInstallationError extends Schema.TaggedError<AntigravityInstallationError>()(
  "AntigravityInstallationError",
  {
    operation: Schema.String,
    detail: Schema.String,
    cause: Schema.optional(Schema.Defect()),
  },
) {
  override get message() {
    return this.detail;
  }
}
const isInstallationError = Schema.is(AntigravityInstallationError);
export interface AntigravityExecutable {
  readonly executablePath: string;
  readonly source: "override" | "path";
  readonly version: string | null;
}

interface AntigravityInstallationService {
  readonly resolve: (
    binaryPath?: string,
    environment?: NodeJS.ProcessEnv,
  ) => Effect.Effect<AntigravityExecutable, AntigravityInstallationError>;
  readonly acquire: (
    binaryPath?: string,
    environment?: NodeJS.ProcessEnv,
  ) => Effect.Effect<AntigravityExecutable, AntigravityInstallationError>;
  readonly compatibility: (
    version: string,
  ) => Effect.Effect<ServerProviderCompatibilityAdvisory | undefined>;
  /** The `agy` on PATH when this release can run it, else null. */
  readonly resolveCompatiblePath: (
    environment?: NodeJS.ProcessEnv,
  ) => Effect.Effect<AntigravityExecutable | null, AntigravityInstallationError>;
}
export class AntigravityInstallation extends Context.Service<
  AntigravityInstallation,
  AntigravityInstallationService
>()("t3/provider/AntigravityInstallation") {
  static readonly layer = Layer.effect(
    AntigravityInstallation,
    Effect.gen(function* () {
      const config = yield* ServerConfig.ServerConfig;
      return yield* makeAntigravityInstallation({ baseDir: config.baseDir });
    }),
  );
}

const installationError = (operation: string, detail: string, cause?: unknown) =>
  new AntigravityInstallationError({
    operation,
    detail,
    ...(cause === undefined ? {} : { cause }),
  });

const wrapFailure = (operation: string, detail: string) => (cause: unknown) =>
  isInstallationError(cause) ? cause : installationError(operation, detail, cause);

function isAntigravityCli(...candidates: ReadonlyArray<string>) {
  return candidates.some((candidate) =>
    /^(?:agy|antigravity)(?:\.(?:exe|cmd|bat))?$/iu.test(candidate.split(/[\\/]/u).at(-1) ?? ""),
  );
}

function parseAntigravityCliVersion(output: string): string | null {
  const match = /^(?:v|agy_acp_server_)?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/u.exec(output.trim());
  return match?.[1] ?? null;
}

/** Hashes `env`, or only the keys that differ from `base`; null when nothing differs. */
function hashProbeEnvironment(env: NodeJS.ProcessEnv, base?: NodeJS.ProcessEnv): string | null {
  if (env === base) return null;
  // Spreading process.env reads every value; list its keys alone and read values once below.
  const keys =
    base === undefined
      ? Object.keys(env)
      : [...new Set([...Reflect.ownKeys(base), ...Reflect.ownKeys(env)])].filter(
          (key): key is string => typeof key === "string",
        );
  const entries = keys
    .filter((key) => (base === undefined ? env[key] !== undefined : env[key] !== base[key]))
    .toSorted()
    .map((key) => [key, env[key] ?? null]);
  if (base !== undefined && entries.length === 0) return null;
  return NodeCrypto.createHash("sha256").update(JSON.stringify(entries)).digest("hex");
}

interface ProbedExternalAntigravity {
  readonly version: string | null;
  readonly supportsAcp: boolean;
  readonly retryable?: boolean;
}

export const makeAntigravityInstallation = Effect.fn("AntigravityInstallation.make")(
  function* (options: { readonly baseDir: string }) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const platform = yield* HostProcess.Platform;
    const environment = yield* HostProcess.Environment;
    const localProbeCache = makeLocalBinaryProbeCache<ProbedExternalAntigravity>({
      probePath: path.join(options.baseDir, "tools", "antigravity-local-probe.json"),
      fs,
      path,
      toPersisted: (probed) =>
        probed.supportsAcp && probed.version !== null && !probed.retryable ? probed.version : null,
      fromPersisted: (version) => ({ version, supportsAcp: true }),
      shouldRetry: (probed) => probed?.retryable === true,
    });
    const compatibility = (version: string) =>
      Effect.succeed(ModelManifest.providerCompatibility(DRIVER, version));
    const executableFile = Effect.fn("AntigravityInstallation.executableFile")(function* (
      filePath: string,
      bytes?: number,
    ) {
      const info = yield* fs.stat(filePath).pipe(Effect.option);
      return (
        Option.isSome(info) &&
        info.value.type === "File" &&
        (bytes === undefined || Number(info.value.size) === bytes) &&
        (platform === "win32" || (info.value.mode & 0o111) !== 0)
      );
    });

    const runExternalProbeCommand = Effect.fn("AntigravityInstallation.runExternalProbeCommand")(
      function* (
        executablePath: string,
        args: ReadonlyArray<string>,
        processEnvironment: NodeJS.ProcessEnv,
        collectStdout: boolean,
      ) {
        const spawnEnv: Record<string, string> = {};
        for (const [key, value] of Object.entries(processEnvironment)) {
          if (value !== undefined) spawnEnv[key] = value;
        }
        spawnEnv.AGY_CLI_DISABLE_AUTO_UPDATE = "true";
        const resolved = yield* resolveSpawnCommand(executablePath, args, { env: spawnEnv }).pipe(
          Effect.provideService(HostProcess.Platform, platform),
        );
        const child = yield* spawner.spawn(
          ChildProcess.make(resolved.command, resolved.args, {
            env: spawnEnv,
            extendEnv: false,
            shell: resolved.shell,
            stdin: "ignore",
            stdout: "pipe",
            stderr: "ignore",
            // Escalate past SIGTERM so a hung PATH binary cannot stall scoped cleanup .
            forceKillAfter: "1 second",
          }),
        );
        return yield* Effect.all(
          [
            collectStdout
              ? collectUint8StreamText({
                  stream: child.stdout,
                  maxBytes: PROBE_MAX_OUTPUT_BYTES,
                }).pipe(Effect.map((result) => (result.truncated ? null : result.text)))
              : Stream.runDrain(child.stdout).pipe(Effect.as("")),
            child.exitCode,
          ],
          { concurrency: "unbounded" },
        );
      },
      Effect.scoped,
      Effect.timeoutOption("5 seconds"),
      // Timeouts and nonzero exits can be transient (cold start, antivirus), so retry after the cooldown.
      Effect.map((result) =>
        Option.isSome(result) && result.value[1] === 0
          ? { output: result.value[0], retryable: false }
          : { output: null, retryable: true },
      ),
      // Node throws ENOEXEC synchronously for non-executable-format files, which Effect surfaces as a defect.
      Effect.catchDefect(() => Effect.succeed({ output: null, retryable: false })),
      // Transient spawn/stream errors retry after the cooldown instead of poisoning the cache.
      Effect.orElseSucceed(() => ({ output: null, retryable: true })),
    );

    // Hashing reads every process.env value, each a scan of the environment. Launcher results
    // expire after their TTL and rerun with the live env, so an env object's hash can be reused.
    const launcherEnvironmentHashes = new WeakMap<NodeJS.ProcessEnv, string | null>();
    const launcherEnvironmentHash = (processEnvironment: NodeJS.ProcessEnv) => {
      const cached = launcherEnvironmentHashes.get(processEnvironment);
      if (cached !== undefined) return cached;
      const hash = hashProbeEnvironment(processEnvironment);
      launcherEnvironmentHashes.set(processEnvironment, hash);
      return hash;
    };

    const probeExternalVersion = Effect.fn("AntigravityInstallation.probeExternalVersion")(
      function* (
        executablePath: string,
        realExecutablePath: string,
        processEnvironment: NodeJS.ProcessEnv,
      ) {
        const info = yield* fs.stat(executablePath);
        const launcher = yield* isLauncherExecutable({ realExecutablePath, platform, fs, path });
        // Instances share this cache, so scope results to what can change them: the whole env for
        // launchers, and an instance's env overrides (such as LD_LIBRARY_PATH) for native binaries.
        const envHash = launcher
          ? launcherEnvironmentHash(processEnvironment)
          : hashProbeEnvironment(processEnvironment, environment);
        const fingerprint = localBinaryFingerprint({ realExecutablePath, info, extra: envHash });
        const probed = yield* localProbeCache.probe({
          executablePath,
          ...(envHash === null ? {} : { cacheKey: `${executablePath}\0${envHash}` }),
          fingerprint,
          persists: !launcher,
          run: Effect.gen(function* () {
            const versionResult = yield* runExternalProbeCommand(
              executablePath,
              ["--version"],
              processEnvironment,
              true,
            );
            if (versionResult.retryable) {
              return {
                version: null,
                supportsAcp: false,
                retryable: true,
              } satisfies ProbedExternalAntigravity;
            }
            const version =
              versionResult.output === null
                ? null
                : parseAntigravityCliVersion(versionResult.output);
            if (version === null) return null;
            const acpResult = yield* runExternalProbeCommand(
              executablePath,
              ["acp", "--help"],
              processEnvironment,
              false,
            );
            return {
              version,
              supportsAcp: acpResult.output !== null,
              ...(acpResult.retryable ? { retryable: true } : {}),
            } satisfies ProbedExternalAntigravity;
          }),
        });
        return probed === null || probed.version === null
          ? null
          : { version: probed.version, supportsAcp: probed.supportsAcp };
      },
      Effect.orElseSucceed(() => null),
    );

    const isCompatiblePathVersion = Effect.fn("AntigravityInstallation.isCompatiblePathVersion")(
      function* (version: string) {
        const status = (yield* compatibility(version))?.status;
        return status !== "broken" && status !== "unsupported" && antigravityServesT3Code(version);
      },
    );

    const commandPath = (command: string, env: NodeJS.ProcessEnv) =>
      resolveCommandPath(command, { env }).pipe(
        Effect.map((resolved) => (resolved === null ? null : path.resolve(resolved))),
        Effect.provideService(HostProcess.Platform, platform),
        Effect.provideService(FileSystem.FileSystem, fs),
        Effect.provideService(Path.Path, path),
      );

    // Resolve per PATH entry so a candidate that is not the CLI falls through to later entries.
    const commandCandidates = Effect.fn("AntigravityInstallation.commandCandidates")(function* (
      command: string,
      processEnvironment = environment,
    ) {
      if (command.includes("/") || command.includes("\\")) {
        const resolved = yield* commandPath(command, processEnvironment);
        return resolved === null ? [] : [resolved];
      }
      // Copy only what the PATH search reads: copying process.env scans the environment per key.
      const searchEnvironment: NodeJS.ProcessEnv = {};
      let pathValue: string | undefined;
      if (platform === "win32") {
        const keys = Object.keys(processEnvironment);
        const pathKey = keys.findLast((key) => key.toUpperCase() === "PATH");
        pathValue = pathKey === undefined ? undefined : processEnvironment[pathKey];
        for (const key of keys) {
          if (key.toUpperCase() === "PATHEXT") searchEnvironment[key] = processEnvironment[key];
        }
      } else {
        pathValue = processEnvironment.PATH;
      }
      const candidates: string[] = [];
      for (const entry of (pathValue ?? "").split(platform === "win32" ? ";" : ":")) {
        if (entry.length === 0) continue;
        const resolved = yield* commandPath(command, { ...searchEnvironment, PATH: entry });
        if (resolved !== null) candidates.push(resolved);
      }
      return candidates;
    });

    const resolveOverride = Effect.fn("AntigravityInstallation.resolveOverride")(function* (
      override: string,
      processEnvironment: NodeJS.ProcessEnv,
    ) {
      for (const candidate of yield* commandCandidates(override, processEnvironment)) {
        if (!(yield* executableFile(candidate))) continue;
        const realExecutablePath = yield* fs.realPath(candidate);
        // Keep launcher symlinks intact: version-manager shims dispatch by their invoked name.
        if (!isAntigravityCli(candidate, realExecutablePath)) continue;
        return {
          executablePath: candidate,
          source: "override" as const,
          version: null,
        } satisfies AntigravityExecutable;
      }
      return yield* installationError(
        "resolve",
        "The custom Antigravity executable is missing or not executable, or it is not the agy CLI.",
      );
    });

    const resolvePath = Effect.fn("AntigravityInstallation.resolvePath")(function* (
      processEnvironment: NodeJS.ProcessEnv,
    ) {
      let incompatible: AntigravityExecutable | null = null;
      let unversioned: AntigravityExecutable | null = null;
      for (const candidate of yield* commandCandidates("agy", processEnvironment)) {
        if (!(yield* executableFile(candidate))) continue;
        const resolved = yield* fs.realPath(candidate).pipe(Effect.option);
        if (Option.isNone(resolved)) continue;
        const realExecutablePath = resolved.value;
        if (!isAntigravityCli(candidate, realExecutablePath)) continue;
        const probed = yield* probeExternalVersion(
          candidate,
          realExecutablePath,
          processEnvironment,
        );
        if (probed === null) {
          // A failed or slow probe must not hide a PATH CLI; the ACP handshake still checks its version.
          unversioned ??= {
            executablePath: candidate,
            source: "path",
            version: null,
          };
          continue;
        }
        const executable = {
          executablePath: candidate,
          source: "path" as const,
          version: probed.version,
        } satisfies AntigravityExecutable;
        const compatible = yield* isCompatiblePathVersion(probed.version);
        if (probed.supportsAcp && compatible) {
          return { _tag: "compatible" as const, executable };
        }
        // Keep older CLIs that predate `acp --help` as incompatible candidates so the user can see which version is installed.
        if (probed.supportsAcp || !compatible) {
          incompatible ??= executable;
        } else {
          // `acp --help` failed or timed out on a supported version: keep it usable but unverified.
          unversioned ??= { ...executable, version: null };
        }
      }
      const fallback = incompatible ?? unversioned;
      return fallback === null ? null : { _tag: "incompatible" as const, executable: fallback };
    });

    const resolve: AntigravityInstallationService["resolve"] = Effect.fn(
      "AntigravityInstallation.resolve",
    )(
      function* (binaryPath?: string, processEnvironment = environment) {
        const override = expandHomePath(binaryPath?.trim() ?? "", yield* HostProcess.HomeDirectory);
        if (override) {
          return yield* resolveOverride(override, processEnvironment);
        }
        const fromPath = yield* resolvePath(processEnvironment);
        if (fromPath?._tag === "compatible") return fromPath.executable;
        if (fromPath !== null) return fromPath.executable;
        return yield* installationError(
          "resolve",
          "Install the Antigravity CLI on this workstation or configure its executable path.",
        );
      },
      Effect.mapError(
        wrapFailure(
          "resolve",
          "Could not read the Antigravity installation. Reinstall it or set a custom executable path.",
        ),
      ),
    );

    const resolveCompatiblePath: AntigravityInstallationService["resolveCompatiblePath"] =
      Effect.fn("AntigravityInstallation.resolveCompatiblePath")(
        function* (processEnvironment = environment) {
          const fromPath = yield* resolvePath(processEnvironment);
          return fromPath?._tag === "compatible" ? fromPath.executable : null;
        },
        Effect.mapError(wrapFailure("resolve", "Could not check the Antigravity CLI on PATH.")),
      );

    return AntigravityInstallation.of({
      resolve,
      acquire: resolve,
      compatibility,
      resolveCompatiblePath,
    });
  },
);
