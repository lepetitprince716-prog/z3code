type ShellRun = {
  readonly text: string;
  readonly finalText?: string;
  readonly calls: ReadonlyArray<{
    readonly step: number;
    readonly tool: string;
    readonly input: unknown;
    readonly id?: string;
    readonly failed?: boolean;
    readonly output?: string;
  }>;
};

const record = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const inputString = (input: unknown, key: string) =>
  record(input) && typeof input[key] === "string" ? input[key] : "";
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// The rest of the heredoc's first line (as in `cat <<'EOF' | bash`) is group 3; the body is group 4.
const HEREDOC = /<<-?[ \t]*(['"]?)(\w+)\1([^\n]*)\n([\s\S]*?)(?:\n[ \t]*\2[ \t]*(?=\n|$)|$)/g;

const SHELL = new Set(["Bash", "Monitor", "exec"]);

type Part = { readonly text: string; readonly op: string };

/**
 * Splits a script on top-level `;`, newlines, `&&` and `||`, keeping quotes, `$(…)`, `{ … }`
 * groups and heredocs whole. Each part keeps the operator after it.
 */
const splitTop = (script: string) => {
  const parts: Array<Part> = [];
  let current = "";
  let depth = 0;
  let quote: string | undefined;
  const push = (op: string) => {
    if (current.trim()) parts.push({ text: current.trim(), op });
    else if (parts.length > 0 && op !== "\n")
      parts[parts.length - 1] = { ...parts[parts.length - 1]!, op };
    current = "";
  };
  for (let i = 0; i < script.length; i++) {
    const c = script[i]!;
    if (quote) {
      current += c;
      if (c === "\\" && quote === '"') current += script[++i] ?? "";
      else if (c === quote) quote = undefined;
      continue;
    }
    if (c === "\\") {
      current += c + (script[++i] ?? "");
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
      current += c;
      continue;
    }
    if (c === "$" && script[i + 1] === "{") {
      const end = script.indexOf("}", i);
      current += script.slice(i, end < 0 ? script.length : end + 1);
      i = end < 0 ? script.length : end;
      continue;
    }
    if (c === "(" || (c === "{" && /[\s;)&|]/.test(current.slice(-1) || " "))) depth++;
    if ((c === ")" || c === "}") && depth > 0) depth--;
    const heredoc = depth === 0 ? /^<<-?[ \t]*(['"]?)(\w+)\1/.exec(script.slice(i)) : null;
    if (heredoc) {
      const close = new RegExp(`\\n[ \\t]*${heredoc[2]}[ \\t]*(?=\\n|$)`).exec(
        script.slice(i + heredoc[0].length),
      );
      const end = close ? i + heredoc[0].length + close.index + close[0].length : script.length;
      current += script.slice(i, end);
      i = end - 1;
      continue;
    }
    const pair = script.slice(i, i + 2);
    if (depth === 0 && (pair === "&&" || pair === "||")) {
      push(pair);
      i++;
      continue;
    }
    if (depth === 0 && (c === ";" || c === "\n")) {
      push(c);
      continue;
    }
    current += c;
  }
  push("");
  return parts;
};

/** Splits a pipeline on top-level `|`. */
const splitPipe = (pipeline: string) => {
  const stages: Array<string> = [];
  let current = "";
  let depth = 0;
  let quote: string | undefined;
  for (let i = 0; i < pipeline.length; i++) {
    const c = pipeline[i]!;
    if (quote) {
      current += c;
      if (c === quote) quote = undefined;
      continue;
    }
    if (c === "'" || c === '"') quote = c;
    if (c === "(") depth++;
    if (c === ")") depth--;
    if (c === "|" && depth === 0 && pipeline[i + 1] !== "|" && pipeline[i - 1] !== "|") {
      stages.push(current.trim());
      current = "";
      continue;
    }
    current += c;
  }
  stages.push(current.trim());
  return stages;
};
const withoutAssignments = (stage: string) =>
  stage.replace(/^(?:\w+=(?:"(?:\\.|[^"\\])*"|'[^']*'|\$\([^)]*\)|\S)*\s+)+/, "");

/** The `splitTop` parts that can run: `false && …` and `true || …` skip what follows that operator. */
const liveParts = (script: string) => {
  const parts = splitTop(script);
  const live: Array<Part> = [];
  let dead: string | undefined;
  for (const [i, part] of parts.entries()) {
    if (dead !== undefined && parts[i - 1]?.op === dead) continue;
    dead = undefined;
    if (
      (/^false$/.test(part.text) && part.op === "&&") ||
      (/^(?:true|:)$/.test(part.text) && part.op === "||")
    )
      dead = part.op;
    else live.push(part);
  }
  return live;
};

/** Scripts the agent wrote in the sample, by path: their source as last written. */
export type Scripts = ReadonlyMap<string, string>;
const baseName = (path: string) => path.replace(/^.*\//, "");
/** A file a shell part writes from a heredoc (`cat > f <<EOF`, `cat <<EOF >> f`, `tee f <<EOF`). */
const heredocWrite = (part: string) => {
  const heredoc = new RegExp(HEREDOC.source).exec(part);
  if (!heredoc) return undefined;
  const outside = withoutAssignments(part.slice(0, heredoc.index) + heredoc[3]);
  const target =
    /^cat\b[^|]*?(>>?)\s*(["']?)([^\s"'|;&<>]+)\2/.exec(outside) ??
    /^tee\s+(-a\s+)?(["']?)([^\s"'|;&<>-][^\s"'|;&<>]*)\2/.exec(outside);
  return target
    ? { path: target[3]!, source: heredoc[4]!, append: /^(?:>>|-a)/.test(target[1] ?? "") }
    : undefined;
};
const noteHeredoc = (part: string, scripts: Map<string, string>) => {
  const write = heredocWrite(part);
  if (!write) return;
  const current = scripts.get(write.path);
  scripts.set(write.path, write.append ? `${current ?? ""}\n${write.source}` : write.source);
};
/** Applies a Codex apply_patch to the scripts: added files, and updated files hunk by hunk. */
const applyPatch = (patch: string, scripts: Map<string, string>) => {
  for (const [, op, path = "", body = ""] of patch.matchAll(
    /^\*\*\* (Add|Update|Delete) File: (.+)\n([\s\S]*?)(?=^\*\*\* (?:Add|Update|Delete) File: |^\*\*\* End Patch|(?![\s\S]))/gm,
  )) {
    const lines = body.split("\n");
    if (op === "Delete") scripts.delete(path);
    else if (op === "Add")
      scripts.set(
        path,
        lines.flatMap((line) => (line.startsWith("+") ? [line.slice(1)] : [])).join("\n"),
      );
    else {
      // Each hunk's old lines become its new ones; a hunk that doesn't apply is appended.
      let source = scripts.get(path) ?? "";
      for (const hunk of body.split(/^@@.*$/m)) {
        const side = (keep: string) =>
          hunk
            .split("\n")
            .filter((line) => line[0] === " " || line[0] === keep)
            .map((line) => line.slice(1))
            .join("\n");
        const [before, after] = [side("-"), side("+")];
        if (!before && !after) continue;
        // A pure addition has no anchor; appending it is exact enough for substring checks.
        const applies = before !== "" && source.includes(before);
        source = applies ? source.replace(before, () => after) : `${source}\n${after}`;
      }
      scripts.set(path, source);
    }
  }
};
/** Records the scripts a call writes: Write, Edit, Codex apply_patch, and heredocs into files. */
const noteWrites = (call: ShellRun["calls"][number], scripts: Map<string, string>) => {
  // A failed Write or Edit left the file as it was.
  if (call.failed && (call.tool === "Write" || call.tool === "Edit")) return;
  const path = inputString(call.input, "file_path");
  if (call.tool === "Write" && path) scripts.set(path, inputString(call.input, "content"));
  if (call.tool === "Edit") {
    const patch = inputString(call.input, "patch");
    const [old, next] = [
      inputString(call.input, "old_string"),
      inputString(call.input, "new_string"),
    ];
    const source = scripts.get(path);
    const all = record(call.input) && call.input.replace_all === true;
    if (patch) applyPatch(patch, scripts);
    else if (source !== undefined && old)
      scripts.set(path, all ? source.replaceAll(old, () => next) : source.replace(old, () => next));
  }
  if (SHELL.has(call.tool) && call.tool !== "exec")
    for (const { text } of liveParts(inputString(call.input, "command")))
      noteHeredoc(text, scripts);
};
/**
 * The scripts the agent had written before each call. Shell edits other than heredocs are not
 * tracked.
 */
const scriptsBefore = (calls: ShellRun["calls"]): Array<Scripts> => {
  const scripts = new Map<string, string>();
  return calls.map((call) => {
    const before = new Map(scripts);
    noteWrites(call, scripts);
    return before;
  });
};
// Where a written script loads or runs another: an import, a require, or a process call.
const SCRIPT_EDGE =
  "(?:\\bimport\\b|\\bfrom\\b|\\brequire\\s*\\(|\\b(?:spawn|exec|fork|execFile|run|call|Popen|check_output|check_call|system)\\w*\\s*\\()";
const SCRIPT_RUNNER =
  /(?:^|[\s(;&|])(?:node|python3?|ruby|perl|deno(?:\s+run)?|bun|tsx|ts-node|bash|sh|zsh|npx\s+tsx)(?=\s)/;
/**
 * The written scripts one pipeline stage runs: named after an interpreter or shell (`node run.mjs
 * signup.mjs`, `python3 /tmp/login.py`), or run by path (`./login.sh`). Scripts match by file
 * name, and a script's imports and process calls of other written scripts are followed.
 */
const runsScripts = (stage: string, scripts: Scripts) => {
  const ran = new Set(
    [...scripts.keys()].filter((path) => {
      const named = new RegExp(
        `(^|[\\s(=;&|'"])((?:[^\\s'"();&|]*/)?${escape(baseName(path))})(?=$|[\\s)'";&|])`,
      ).exec(stage);
      if (!named) return false;
      const before = stage.slice(0, named.index + named[1]!.length);
      return SCRIPT_RUNNER.test(before) || (/^[\s(]*$/.test(before) && named[2]!.includes("/"));
    }),
  );
  for (const path of ran)
    for (const other of scripts.keys())
      if (
        !ran.has(other) &&
        new RegExp(
          `${SCRIPT_EDGE}[^\\n;]*?['"\`](?:[^'"\`\\s]*/)?${escape(baseName(other))}['"\`]`,
        ).test(scripts.get(path)!)
      )
        ran.add(other);
  return [...ran];
};

/**
 * For each call, the source of the scripts its shell command runs that the agent wrote earlier in
 * the sample, so a check on commands also sees what a written script does.
 */
export const scriptSources = (calls: ShellRun["calls"]): Array<Array<string>> => {
  const before = scriptsBefore(calls);
  return calls.map((call, index) => {
    if (!SHELL.has(call.tool) || call.tool === "exec") return [];
    const scripts = new Map(before[index]);
    const ran = new Set<string>();
    for (const { text } of liveParts(inputString(call.input, "command"))) {
      for (const stage of splitPipe(text))
        for (const path of runsScripts(stage, scripts)) ran.add(scripts.get(path)!);
      noteHeredoc(text, scripts);
    }
    return [...ran];
  });
};

/**
 * A program's argv written as a list of string literals, as in `subprocess.run(['adb', 'pair',
 * host])`, read as the command line it runs, so a consumer regex like `adb\s+pair` matches it.
 * The list may span lines.
 */
export const argvForm = (text: string) =>
  text.replace(/\[\s*((['"])(?:[^[\]]|\[[^[\]\n]*\])*)\]/g, (_, items: string) =>
    items
      .split(",")
      .map((item) => item.trim().replace(/^(['"])(.*)\1$/, "$2"))
      .filter((item) => item.length > 0)
      .join(" "),
  );
