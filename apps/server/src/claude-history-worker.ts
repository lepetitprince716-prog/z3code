// First, so the network guard is in place before any other module of this process runs.
import "./networkGuard/install.ts";
import { runClaudeHistoryWorker } from "./claudeHistoryWorker.ts";

const [method, sessionId, rawOptions] = process.argv.slice(2);
await runClaudeHistoryWorker(method, sessionId, rawOptions);
