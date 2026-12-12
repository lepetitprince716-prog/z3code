// @effect-diagnostics nodeBuiltinImport:off globalConsole:off - A CI entry point that runs system commands in order and prints each one.
// The run-time egress check from docs/z3code/spec.md ("How it is enforced", Run time). On Linux it
// creates a network namespace whose only way out is a dummy interface that drops and counts every
// packet, starts a DNS sink and a proxy listener on the namespace's loopback, checks that each
// probe catches what it should, then runs the driver (drive.ts) against the built server inside
// the namespace and fails on any counted packet, DNS query, proxy connection, guard refusal,
// error-level log record, failed step or abnormal exit. Privileged commands go through sudo; the
// server, the driver and the proxy listener run as the invoking user.
//
//   node scripts/egress-check/run.ts                  Linux, needs passwordless sudo, ip and nft
//   node scripts/egress-check/run.ts --no-namespace   any system: the driver alone, no packet checks
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";

import { drive, type DriveResult, withDeadline } from "./drive.ts";
import { parsePacketCounts, ruleset, TABLE } from "./nft.ts";
import { readRecords } from "./records.ts";
import { judge, type NamespaceEvidence, selfTestFailures } from "./verdict.ts";

const INTERFACE = "egress0";
const PROXY_PORT = 3128;
const PROXY_URL = `http://127.0.0.1:${PROXY_PORT}`;
const PROXY_VARIABLES = ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY"];
const SERVER_LOG_TAIL = 60;

const { values } = NodeUtil.parseArgs({
  options: { "no-namespace": { type: "boolean", default: false } },
});
// oxlint-disable-next-line t3code/no-global-process-runtime -- A standalone CI entry point with no Effect runtime.
const platform = NodeOS.platform();
if (!values["no-namespace"] && platform !== "linux") {
  console.error(
    `egress-check: the namespace run needs Linux network namespaces and nftables, and this is ${platform}. Use --no-namespace to run only the driver.`,
  );
  process.exit(1);
}

const here = import.meta.dirname;
const work = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "egress-check-"));
const NAMESPACE = NodePath.basename(work);

const report = (failures: ReadonlyArray<string>, result: DriveResult) => {
  if (failures.length === 0) {
    console.log("egress-check: passed");
    return 0;
  }
  console.error(`egress-check: FAILED on ${failures.length} condition(s)\n`);
  for (const failure of failures) console.error(`- ${failure}\n`);
  const log = NodeFS.readFileSync(result.serverLog, "utf8").split("\n");
  console.error(`Last ${SERVER_LOG_TAIL} lines of the server log:`);
  console.error(
    log
      .filter((line) => !/Token:|\/pair#|[█▀▄]/.test(line))
      .slice(-SERVER_LOG_TAIL)
      .join("\n"),
  );
  return 1;
};

const runWithoutNamespace = async () => {
  const result = await drive({ work });
  process.exitCode = report(
    judge({ drive: result, serverLog: NodeFS.readFileSync(result.serverLog, "utf8") }),
    result,
  );
  console.log(
    "egress-check: packets, DNS queries and proxy connections were not checked; they need the namespace.",
  );
};

const sudo = (...args: Array<string>) => {
  console.log(`+ sudo ${args.join(" ")}`);
  return NodeChildProcess.execFileSync("sudo", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });
};

// Switching users through a login session inside the namespace can itself cause a DNS lookup.
const asUser = (env: Readonly<Record<string, string>>, ...args: Array<string>) => [
  "ip",
  "netns",
  "exec",
  NAMESPACE,
  "setpriv",
  `--reuid=${NodeOS.userInfo().uid}`,
  `--regid=${NodeOS.userInfo().gid}`,
  "--clear-groups",
  "--",
  "env",
  "-i",
  ...Object.entries(env).map(([name, value]) => `${name}=${value}`),
  process.execPath,
  ...args,
];

const userEnv = {
  PATH: [NodePath.dirname(process.execPath), "/usr/bin", "/bin"].join(NodePath.delimiter),
  HOME: work,
  TMPDIR: work,
};

// What the server and every program it starts get on top of userEnv.
const serverEnv = {
  ...Object.fromEntries(
    PROXY_VARIABLES.flatMap((name) => [
      [name, PROXY_URL],
      [name.toLowerCase(), PROXY_URL],
    ]),
  ),
  NODE_USE_ENV_PROXY: "1",
};

/** Waits for its readiness line; it stops when its standard input closes. */
const startSink = async (name: string, args: Array<string>) => {
  console.log(`+ sudo ${args.join(" ")}`);
  const child = NodeChildProcess.spawn("sudo", args, { stdio: ["pipe", "pipe", "inherit"] });
  const exited = new Promise<number | null>((resolve) => child.once("exit", resolve));
  await withDeadline(
    new Promise<void>((resolve, reject) => {
      child.stdout.on("data", (chunk: Buffer) => {
        process.stdout.write(chunk);
        if (chunk.toString().includes("listening")) resolve();
      });
      void exited.then((code) => reject(new Error(`the ${name} exited with code ${code}`)));
    }),
    15,
    `starting the ${name}`,
  );
  return {
    stop: async () => {
      if (child.exitCode !== null || child.signalCode !== null) {
        throw new Error(`the ${name} stopped before the test finished`);
      }
      child.stdin.end();
      const code = await withDeadline(exited, 10, `stopping the ${name}`);
      if (code !== 0) throw new Error(`the ${name} exited with code ${code}`);
    },
  };
};

const runUser = (what: string, seconds: number, args: Array<string>) => {
  console.log(`+ sudo ${args.join(" ")}`);
  const child = NodeChildProcess.spawn("sudo", args, { stdio: ["ignore", "inherit", "inherit"] });
  return withDeadline(
    new Promise<number | null>((resolve) => child.once("exit", resolve)),
    seconds,
    what,
  ).finally(() => {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
  });
};

const readEvidence = (dnsRecords: string, proxyRecords: string): NamespaceEvidence => ({
  packets: parsePacketCounts(
    sudo("ip", "netns", "exec", NAMESPACE, "nft", "-j", "list", "table", "inet", TABLE),
  ),
  dnsQueries: readRecords(dnsRecords),
  proxyConnections: readRecords(proxyRecords),
});

const runInNamespace = async () => {
  const dnsRecords = NodePath.join(work, "dns-queries.jsonl");
  const proxyRecords = NodePath.join(work, "proxy-connections.jsonl");
  const rules = NodePath.join(work, "egress.nft");
  const resolvConf = NodePath.join(work, "resolv.conf");
  // Created by this user, so the DNS sink, which runs as root, appends to files the user owns.
  NodeFS.writeFileSync(dnsRecords, "");
  NodeFS.writeFileSync(proxyRecords, "");
  NodeFS.writeFileSync(rules, ruleset());
  NodeFS.writeFileSync(resolvConf, "nameserver 127.0.0.1\n");
  const sinks: Array<{ stop: () => Promise<void> }> = [];
  sudo("ip", "netns", "add", NAMESPACE);
  try {
    sudo("ip", "-n", NAMESPACE, "link", "set", "lo", "up");
    sudo("ip", "-n", NAMESPACE, "link", "add", INTERFACE, "type", "dummy");
    // Before the interface comes up, so the kernel's first ICMPv6 lands in its own counter.
    sudo("ip", "netns", "exec", NAMESPACE, "nft", "--numeric", "-f", rules);
    // Documentation ranges that leave the self-test's targets outside the interface's own subnets.
    sudo("ip", "-n", NAMESPACE, "addr", "add", "192.0.2.1/24", "dev", INTERFACE);
    sudo("ip", "-n", NAMESPACE, "addr", "add", "2001:db8:ffff::1/64", "dev", INTERFACE, "nodad");
    sudo("ip", "-n", NAMESPACE, "link", "set", INTERFACE, "up");
    sudo("ip", "-n", NAMESPACE, "route", "add", "default", "dev", INTERFACE);
    sudo("ip", "-n", NAMESPACE, "-6", "route", "add", "default", "dev", INTERFACE);
    // `ip netns exec` mounts /etc/netns/<name>/resolv.conf over /etc/resolv.conf.
    sudo("mkdir", "-p", `/etc/netns/${NAMESPACE}`);
    sudo("cp", resolvConf, `/etc/netns/${NAMESPACE}/resolv.conf`);

    // Port 53 needs root; everything else runs as the user.
    sinks.push(
      await startSink("DNS sink", [
        "ip",
        "netns",
        "exec",
        NAMESPACE,
        process.execPath,
        NodePath.join(here, "dns-sink.ts"),
        dnsRecords,
        "53",
      ]),
    );
    sinks.push(
      await startSink(
        "proxy listener",
        asUser(userEnv, NodePath.join(here, "proxy-sink.ts"), proxyRecords, `${PROXY_PORT}`),
      ),
    );

    const selfTestExit = await runUser(
      "the self-test client",
      30,
      asUser({ ...userEnv, ...serverEnv }, NodePath.join(here, "self-test-client.ts")),
    );
    if (selfTestExit !== 0) throw new Error(`probe self-test exited with code ${selfTestExit}`);
    const selfTest = selfTestFailures(readEvidence(dnsRecords, proxyRecords));
    if (selfTest.length > 0) {
      console.error(
        "egress-check: FAILED the probe self-test, so a clean run would prove nothing\n",
      );
      for (const failure of selfTest) console.error(`- ${failure}\n`);
      process.exitCode = 1;
      return;
    }
    console.log("egress-check: self-test passed; clearing the probes' records");
    NodeFS.writeFileSync(dnsRecords, "");
    NodeFS.writeFileSync(proxyRecords, "");
    sudo("ip", "netns", "exec", NAMESPACE, "nft", "--numeric", "-f", rules);
    console.log("egress-check: packet counters reset; starting the driver");

    const runWork = NodePath.join(work, "run");
    // Above the sum of the driver's own step deadlines.
    const driverExit = await runUser(
      "the driver",
      450,
      asUser(
        userEnv,
        NodePath.join(here, "drive.ts"),
        "--work",
        runWork,
        "--namespace",
        "--server-env",
        JSON.stringify(serverEnv),
      ),
    );
    const resultFile = NodePath.join(runWork, "result.json");
    if (!NodeFS.existsSync(resultFile)) {
      throw new Error(`the driver exited with code ${driverExit} before it wrote ${resultFile}`);
    }
    const result = JSON.parse(NodeFS.readFileSync(resultFile, "utf8")) as DriveResult;
    // Stopping the proxy listener records connections still open.
    await Promise.all(sinks.splice(0).map((sink) => sink.stop()));
    const evidence = readEvidence(dnsRecords, proxyRecords);
    console.log(
      `egress-check: the kernel's own neighbour discovery and multicast listener reports: ${evidence.packets.kernelIcmpv6} packet(s), not judged`,
    );
    process.exitCode = report(
      judge({
        drive: result,
        serverLog: NodeFS.readFileSync(result.serverLog, "utf8"),
        namespace: evidence,
      }),
      result,
    );
    if (driverExit !== 0) throw new Error(`the driver exited with code ${driverExit}`);
  } finally {
    for (const sink of sinks)
      await sink.stop().catch((error: Error) => console.error(error.message));
    cleanUp();
  }
};

// Each command runs even when one before it fails. A leaked process fails the check.
const cleanUp = () => {
  const attempt = (run: () => void) => {
    try {
      run();
    } catch (error) {
      console.error(`egress-check: cleanup failed: ${(error as Error).message}`);
      process.exitCode = 1;
    }
  };
  attempt(() => {
    const leftover = sudo("ip", "netns", "pids", NAMESPACE).split("\n").filter(Boolean);
    if (leftover.length === 0) return;
    throw new Error(`${leftover.length} process(es) left in the namespace`);
  });
  attempt(() => sudo("ip", "netns", "delete", NAMESPACE));
  const config = `/etc/netns/${NAMESPACE}`;
  if (NodeFS.existsSync(`${config}/resolv.conf`))
    attempt(() => sudo("unlink", `${config}/resolv.conf`));
  if (NodeFS.existsSync(config)) attempt(() => sudo("rmdir", config));
};

try {
  await (values["no-namespace"] ? runWithoutNamespace() : runInNamespace());
} catch (error) {
  console.error(`egress-check: FAILED: ${(error as Error).message}`);
  process.exitCode = 1;
} finally {
  NodeFS.rmSync(work, { recursive: true, force: true });
}
