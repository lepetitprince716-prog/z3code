// Agent shells carry real provider credentials (CLIProxy sets ANTHROPIC_AUTH_TOKEN and
// ANTHROPIC_BASE_URL) and the agent's own z3code state. Tests that read the ambient environment
// then pass or fail by who runs them. Tests that need one of these variables set it
// themselves. Set Z3CODE_TEST_KEEP_PROVIDER_ENV=1 to keep them, for example for a live run.
const PROVIDER_ENV_PREFIXES = ["ANTHROPIC_", "CLAUDE_", "CODEX_", "OPENAI_", "Z3CODE_"];

const KEPT_ENV = new Set([
  // CI sets these so the transfer budget and wire benchmark tests write reports for the job summary.
  "Z3CODE_TRANSFER_BUDGET_REPORT_PATH",
  "Z3CODE_TRANSFER_BUDGET_RESULT_PATH",
  "Z3CODE_TRANSFER_BUDGET_SCENARIOS_PATH",
  "Z3CODE_WIRE_BENCHMARK_REPORT_PATH",
  "Z3CODE_WIRE_BENCHMARK_RESULT_PATH",
  "Z3CODE_CLIENT_WIRE_BENCHMARK_REPORT_PATH",
  "Z3CODE_CLIENT_WIRE_BENCHMARK_RESULT_PATH",
]);

if (process.env.Z3CODE_TEST_KEEP_PROVIDER_ENV !== "1") {
  for (const key of Object.keys(process.env)) {
    if (KEPT_ENV.has(key)) continue;
    if (PROVIDER_ENV_PREFIXES.some((prefix) => key.startsWith(prefix))) {
      delete process.env[key];
    }
  }
}
