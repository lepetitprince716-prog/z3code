import { describe, expect, it } from "vite-plus/test";

import {
  checkPrograms,
  findProgramStarts,
  parseProgramList,
  programListPath,
  runProgramCheck,
} from "./check-programs.ts";

const feature = "apps/server/src/feature.ts";
const wrapperFile = "apps/server/src/toolRunner.ts";
const wrapperSource = [
  'import { spawnSync } from "node:child_process";',
  "export function runTool(command: string, args: ReadonlyArray<string>) {",
  "  return spawnSync(command, args);",
  "}",
].join("\n");

const list = parseProgramList(
  [
    "# header",
    "[programs]",
    "git Local repository work.",
    "[wrappers]",
    `${wrapperFile}#runTool runTool 0 Runs a local tool.`,
  ].join("\n"),
);

function problemsIn(content: string, path = feature): ReadonlyArray<string> {
  return checkPrograms(
    [
      { path: wrapperFile, content: wrapperSource },
      { path, content },
    ],
    list,
  )
    .filter((problem) => problem.location.startsWith(`${path}:`))
    .map((problem) => problem.found);
}

function startsIn(content: string, path = feature): ReadonlyArray<string> {
  return findProgramStarts({ path, content }, []).map((finding) =>
    finding.kind === "program" ? finding.name : `${finding.kind} ${finding.key}`,
  );
}

const childProcess = 'import { spawn, exec } from "node:child_process";\n';
const effectProcess = 'import { ChildProcess } from "effect/process";\n';

describe("check-programs", () => {
  it.each([
    ["a named import", `${childProcess}spawn("curl", ["-s"]);`],
    [
      "an aliased import",
      'import { execFile as run } from "node:child_process";\nrun("curl", []);',
    ],
    ["a namespace import", 'import * as Proc from "node:child_process";\nProc.spawnSync("curl");'],
    ["a default import", 'import cp from "child_process";\ncp.execFileSync("curl", []);'],
    ["an import-equals", 'import cp = require("child_process");\ncp.spawn("curl");'],
    [
      "a renamed destructure",
      'const { spawn: start } = require("node:child_process");\nstart("curl", []);',
    ],
    [
      "a property alias",
      'import * as Proc from "node:child_process";\nconst go = Proc.spawn;\ngo("curl");',
    ],
    ["a function alias", `${childProcess}const go = spawn;\ngo("curl");`],
    [
      "promisify",
      'import { execFile } from "node:child_process";\nconst run = NodeUtil.promisify(execFile);\nrun("curl", []);',
    ],
    ["bind", `${childProcess}const go = spawn.bind(null);\ngo("curl");`],
    ["call", `${childProcess}spawn.call(null, "curl", []);`],
    ["apply", `${childProcess}spawn.apply(null, ["curl", []]);`],
    [
      "a createRequire result",
      'const load = createRequire(import.meta.url);\nconst cp = load("node:child_process");\ncp.spawn("curl");',
    ],
    ["node-pty", 'import * as pty from "node-pty";\npty.spawn("curl", [], {});'],
    ["Effect's array form", `${effectProcess}ChildProcess.make("curl", ["-s"]);`],
    ["Effect's tagged template", `${effectProcess}ChildProcess.make\`curl -s \${url}\`;`],
    [
      "Effect's options then a tagged template",
      `${effectProcess}ChildProcess.make({ cwd })\`curl -s \${url}\`;`,
    ],
    [
      "Effect's module path",
      'import * as ChildProcess from "effect/process/ChildProcess";\nChildProcess.prefix("curl");',
    ],
    ["a constant", `${childProcess}const tool = "curl";\nspawn(tool, []);`],
    ["a runner object", 'runner.run({ command: "curl", args: ["-s"] });'],
    ["a wrapper", 'import { runTool } from "./toolRunner.ts";\nrunTool("curl", []);'],
    ["a Rust command", 'let out = Command::new("curl").arg("-s").output();'],
  ])("reports an unlisted program started through %s", (_, content) => {
    const path = content.includes("Command::new") ? "native/tool/src/main.rs" : feature;
    expect(problemsIn(content, path)).toEqual(['starts "curl"']);
  });

  it("passes a listed program", () => {
    expect(problemsIn(`${childProcess}spawn("git", ["status"]);`)).toEqual([]);
    expect(problemsIn('runner.run({ command: "git", args: ["status"] });')).toEqual([]);
    expect(problemsIn(`${childProcess}spawn("git", ["-c", "core.pager=cat", "log"]);`)).toEqual([]);
  });

  it("reads every literal a conditional or fallback can take", () => {
    expect(startsIn(`${childProcess}spawn(windows ? "where.exe" : "which", []);`)).toEqual([
      "where.exe",
      "which",
    ]);
    expect(startsIn(`${childProcess}spawn(settings.binaryPath || "codex", []);`)).toEqual([
      "codex",
      `variable ${feature}#<module>`,
    ]);
  });

  it("reports a new start point whose program is not a literal, by function", () => {
    expect(
      problemsIn(
        `${childProcess}export function launch(bin: string) {\n  return spawn(bin, []);\n}`,
      ),
    ).toEqual(["starts a program whose name is not a literal, in launch"]);
    expect(
      startsIn(
        `${effectProcess}const start = Effect.fn("Feature.start")(function* (bin: string) {\n  yield* ChildProcess.make(bin, []);\n});`,
      ),
    ).toEqual([`variable ${feature}#Feature.start`]);
    expect(
      startsIn(`${childProcess}class Launcher {\n  open(bin: string) {\n    spawn(bin);\n  }\n}`),
    ).toEqual([`variable ${feature}#Launcher.open`]);
    expect(startsIn(`${effectProcess}ChildProcess.make\`\${bin} --version\`;`)).toEqual([
      `variable ${feature}#<module>`,
    ]);
  });

  it("reports a new wrapper as a start point and points at [wrappers]", () => {
    const content = `import { execFileSync } from "node:child_process";\nexport function runOther(command: string) {\n  return execFileSync(command);\n}`;
    const [problem] = checkPrograms([{ path: feature, content }], []);
    expect(problem?.found).toBe("starts a program whose name is not a literal, in runOther");
    expect(problem?.action).toContain("[wrappers]");
  });

  it("matches a wrapper only in its own module", () => {
    expect(problemsIn('import { runTool } from "./otherRunner.ts";\nrunTool("curl", []);')).toEqual(
      [],
    );
    expect(
      problemsIn('import * as Tools from "./toolRunner.ts";\nTools.runTool(pickTool(), []);'),
    ).toEqual(["starts a program whose name is not a literal, in <module>"]);
  });

  it.each([
    ["exec", `${childProcess}exec("curl -s x");`, ['starts "curl"']],
    ["a shell option", `${childProcess}spawn("git", ["status"], { shell: true });`, []],
    ["sh -c", `${childProcess}spawn("sh", ["-c", script]);`, ['starts "sh"']],
    ["a login shell", `${childProcess}spawn(userShell, ["-ilc", script]);`, ["variable"]],
    ["cmd /c", 'runner.run({ command: "cmd.exe", args: ["/c", line] });', ['starts "cmd.exe"']],
    [
      "a wrapper",
      'import { runTool } from "./toolRunner.ts";\nrunTool("bash", ["-c", line]);',
      ['starts "bash"'],
    ],
  ])("reports a command line handed to a shell through %s", (_, content, others) => {
    const found = problemsIn(content);
    expect(found).toContain("runs a command line through a shell, in <module>");
    expect(found.filter((text) => !text.startsWith("runs a command line"))).toEqual(
      others.map((other) =>
        other === "variable" ? "starts a program whose name is not a literal, in <module>" : other,
      ),
    );
  });

  it("does not take a shell option set to false for a shell", () => {
    expect(problemsIn(`${childProcess}spawn("git", ["status"], { shell: false });`)).toEqual([]);
  });

  it("reports process code inside a string and native process calls", () => {
    expect(
      startsIn('const source = `const { spawn } = require("node:child_process"); spawn(cmd);`;'),
    ).toEqual([`variable ${feature}#<module>`]);
    expect(startsIn("#!/bin/sh\ncurl -s x\n", "apps/web/scripts/fetch.sh")).toEqual([
      "shell apps/web/scripts/fetch.sh#<script>",
    ]);
    expect(startsIn('system("curl -s x");', "native/tool/src/main.c")).toEqual([
      "shell native/tool/src/main.c#<native>",
    ]);
  });

  it("ignores a schema that describes a command", () => {
    expect(
      startsIn(
        "const Server = Schema.Struct({ command: Schema.String, args: Schema.Array(Schema.String) });",
      ),
    ).toEqual([]);
  });

  it("reports every entry that no longer matches the source", () => {
    const entries = parseProgramList(
      [
        "[programs]",
        "curl Was used by the feature.",
        "[variable]",
        `${feature}#launch Was a launcher.`,
        "[shell]",
        `${feature}#runLine Was a shell line.`,
        "[wrappers]",
        `${wrapperFile}#runTool runTool 0 Was a wrapper.`,
      ].join("\n"),
    );
    expect(
      checkPrograms([{ path: feature, content: "export const nothing = 1;" }], entries),
    ).toEqual([
      {
        location: `${programListPath}:2`,
        found: '"curl" is no longer started anywhere',
        action: "delete the entry",
      },
      {
        location: `${programListPath}:4`,
        found: `"${feature}#launch" no longer starts a program whose name is not a literal`,
        action: "delete the entry",
      },
      {
        location: `${programListPath}:6`,
        found: `"${feature}#runLine" no longer runs a shell command line`,
        action: "delete the entry",
      },
      {
        location: `${programListPath}:8`,
        found: `"${wrapperFile}#runTool" no longer starts a program its caller names`,
        action: "delete the entry",
      },
    ]);
  });

  it("reports malformed entries", () => {
    const entries = parseProgramList(
      [
        "git",
        "git Twice.",
        "[variable]",
        "launch No file.",
        "[wrappers]",
        `${wrapperFile}#runTool Runs a tool.`,
      ].join("\n"),
    );
    const found = checkPrograms([], entries).map((problem) => problem.found);
    expect(found).toEqual(
      expect.arrayContaining([
        '"git" has no reason',
        '"git" is listed twice',
        '"launch" is not a file and function name',
        `wrapper "${wrapperFile}#runTool" does not say how it is called`,
      ]),
    );
  });

  it("lists every program start in the tree", () => {
    expect(runProgramCheck().problems).toEqual([]);
  });
});
