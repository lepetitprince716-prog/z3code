// @effect-diagnostics nodeBuiltinImport:off - Shared by standalone probe processes that use Node built-ins only.
import * as NodeFS from "node:fs";

/** Probes append one JSON object per line, so a probe that dies mid-run still leaves its records. */
export const appendRecord = (file: string, record: object) =>
  NodeFS.appendFileSync(file, `${JSON.stringify(record)}\n`);

export const readRecords = (file: string): Array<Record<string, unknown>> =>
  NodeFS.readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as Record<string, unknown>);
