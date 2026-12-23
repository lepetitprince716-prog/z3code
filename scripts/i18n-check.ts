#!/usr/bin/env node
// @effect-diagnostics nodeBuiltinImport:off globalConsole:off - A one-shot CI check; synchronous Node APIs keep it small.
// Fails when a committed GT catalog drifts from the source: `gt generate --check` would write a
// different en.json, or a locale catalog's keys differ from en.json. Also fails when a Chinese entry
// still holds the English text or a retired word. Needs no GT credentials or network.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

const APPS = ["apps/web"];
const root = NodePath.resolve(import.meta.dirname, "..");
let failed = false;

/** Names and units that Chinese keeps as they are. */
const SAME_IN_CHINESE = new Set([
  "Assembly",
  "CPU",
  "Code Mode",
  "KB",
  "Linux/WSL",
  "MB",
  "MCP URL",
  "PID",
  "Span",
  "Tailscale HTTPS",
  "Webhook URL",
]);

/** Each concept has one Chinese word; these are the ones it replaced. */
const RETIRED_CHINESE = {
  线程: "会话",
  提供方: "提供商",
  子代理: "子智能体",
  工作站: "工位",
  侧边聊天: "侧聊",
  点按: "点击",
  载入: "加载",
  "「": "“",
  "」": "”",
};

/** A catalog entry's own text, without its variable names, branch names and tags. */
function catalogText(entry: unknown): string {
  if (typeof entry === "string") return entry;
  if (Array.isArray(entry)) {
    if (entry.length === 1 && typeof entry[0] === "string") return " ";
    const [, kind, branches] = entry;
    if (
      (kind === "plural" || kind === "select" || kind === "selectordinal") &&
      typeof branches === "object" &&
      branches !== null
    )
      return Object.values(branches).map(catalogText).join(" ");
    return entry.map(catalogText).join("");
  }
  if (typeof entry === "object" && entry !== null && "c" in entry) return catalogText(entry.c);
  return "";
}

function readCatalog(app: string, locale: string): Record<string, unknown> {
  const path = NodePath.join(root, app, `src/i18n/translations/${locale}.json`);
  return JSON.parse(NodeFS.readFileSync(path, "utf8"));
}

function wordingProblems(app: string): string[] {
  const chinese = readCatalog(app, "zh");
  return Object.entries(readCatalog(app, "en")).flatMap(([key, source]) => {
    const english = catalogText(source).trim();
    const translated = catalogText(chinese[key]).trim();
    const problems: string[] = [];
    if (/[A-Za-z]{2}/.test(english) && translated === english && !SAME_IN_CHINESE.has(english))
      problems.push("is still English");
    if (english.includes("...") || translated.includes("..."))
      problems.push("writes `...` for `…`");
    for (const [retired, word] of Object.entries(RETIRED_CHINESE))
      if (translated.includes(retired)) problems.push(`says ${retired} for ${word}`);
    return problems.map((problem) => `  ${key} ${problem}: ${JSON.stringify(chinese[key])}`);
  });
}

for (const app of APPS) {
  // The gt CLI runs through Node because the `.bin/gt` shim is a shell script Windows cannot spawn.
  const gt = NodeChildProcess.spawnSync(
    process.execPath,
    ["node_modules/gt/bin/main.js", "generate", "--check"],
    { cwd: NodePath.join(root, app), encoding: "utf8" },
  );
  if (gt.status !== 0) {
    failed = true;
    console.error(`${app}: catalogs are out of date\n${gt.stdout}${gt.stderr}`);
  }
  const problems = wordingProblems(app);
  if (problems.length > 0) {
    failed = true;
    console.error(`${app}: wording to fix in the catalogs\n${problems.join("\n")}`);
  }
}

if (failed) {
  console.error(
    "\nRun `vp run i18n:generate` in the app, then translate any new keys in every locale catalog. docs/internals/14_i18n.md has the words to use.",
  );
  process.exitCode = 1;
} else {
  console.log(`i18n catalogs match the source in ${APPS.join(", ")}.`);
}
