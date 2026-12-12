export type T3McpToolLogo = "t3-code";

export interface T3McpToolPresentation {
  readonly displayName: string;
  readonly logo: T3McpToolLogo;
}

export type T3McpToolSummaryAction =
  | "capabilities"
  | "delegate"
  | "task-status"
  | "task-cancel"
  | "schedule-run"
  | "schedule-create"
  | "schedule-list"
  | "schedule-update"
  | "schedule-delete"
  | "thread-create"
  | "thread-list"
  | "thread-read"
  | "thread-send"
  | "thread-wait"
  | "thread-interrupt"
  | "workflow-stop"
  | "background-wait"
  | "thread-configuration"
  | "thread-configure"
  | "thread-fork"
  | "thread-merge"
  | "thread-search"
  | "thread-transfers"
  | "thread-organize"
  | "thread-update"
  | "queue-list"
  | "queue-read"
  | "queue-edit"
  | "queue-cancel"
  | "queue-reorder"
  | "queue-steer"
  | "question-list"
  | "question-read"
  | "question-respond"
  | "worktree-handoff"
  | "worktree-list"
  | "worktree-status"
  | "project-list"
  | "project-read"
  | "project-create"
  | "project-update"
  | "project-delete"
  | "environment-read"
  | "environment-links"
  | "environment-update"
  | "theme-read"
  | "theme-set"
  | "attachment-prepare"
  | "attachment-discard"
  | "attachment-send"
  | "send-to-user"
  | "browser-run"
  | "browser-guide";

export interface T3McpToolDefinition {
  readonly displayName: string;
  readonly labels: readonly [action: string, running: string, completed: string, detail: string];
  readonly icon: "t3-code" | "browser";
  readonly summaryAction: T3McpToolSummaryAction;
}

function tool(
  labels: T3McpToolDefinition["labels"],
  summaryAction: T3McpToolSummaryAction,
  icon: T3McpToolDefinition["icon"] = "t3-code",
  displayName = `${labels[0]} ${labels[3]}`,
): T3McpToolDefinition {
  return { displayName, labels, icon, summaryAction };
}

// Keep earlier server and tool spellings readable in saved timelines.
const T3_MCP_SERVER_ALIASES = new Set([
  "z3code-direct",
  "z3code_direct",
  "t3code",
  "t3-code",
  "t3_code",
  "z3code",
  "t3-code-direct",
  "t3_code_direct",
]);

const T3_MCP_TOOLS: Readonly<Record<string, T3McpToolDefinition>> = {
  orchestrator_capabilities: tool(
    ["Get", "Getting", "Got", "orchestration capabilities"],
    "capabilities",
  ),
  delegate_task: tool(["Delegate", "Delegating", "Delegated", "a child task"], "delegate"),
  task_status: tool(["Get", "Getting", "Got", "delegated task status"], "task-status"),
  task_cancel: tool(
    ["Cancel", "Canceling", "Requested cancellation of", "a delegated task"],
    "task-cancel",
  ),
  schedule_task: tool(["Schedule", "Scheduling", "Scheduled", "a task"], "schedule-create"),
  list_scheduled_tasks: tool(["List", "Listing", "Listed", "scheduled tasks"], "schedule-list"),
  update_scheduled_task: tool(
    ["Update", "Updating", "Updated", "a scheduled task"],
    "schedule-update",
  ),
  delete_scheduled_task: tool(
    ["Delete", "Deleting", "Requested deletion of", "a scheduled task"],
    "schedule-delete",
  ),
  create_threads: tool(["Create", "Creating", "Created", "z3code threads"], "thread-create"),
  thread_start: tool(["Start", "Starting", "Started", "a z3code thread"], "thread-create"),
  thread_list: tool(["List", "Listing", "Listed", "z3code threads"], "thread-list"),
  thread_read: tool(["Read", "Reading", "Read", "a z3code thread"], "thread-read"),
  thread_send: tool(["Send", "Sending", "Sent", "to a z3code thread"], "thread-send"),
  thread_wait: tool(["Wait", "Waiting", "Waited", "for a z3code thread"], "thread-wait"),
  workflow_stop: tool(["Stop", "Stopping", "Requested a stop for", "a workflow"], "workflow-stop"),
  background_wait: tool(["Update", "Updating", "Updated", "background waits"], "background-wait"),
  thread_interrupt: tool(
    ["Interrupt", "Interrupting", "Requested an interrupt of", "a z3code thread"],
    "thread-interrupt",
  ),
  worktree_handoff: tool(
    ["Hand off", "Handing off", "Handed off", "thread to a git worktree"],
    "worktree-handoff",
  ),
  worktree_status: tool(["Get", "Getting", "Got", "thread worktree status"], "worktree-status"),
  run_scheduled_task_now: tool(
    ["Run", "Running", "Requested a run of", "a scheduled task"],
    "schedule-run",
  ),
  queue: tool(["Manage", "Managing", "Managed", "queued messages"], "queue-edit"),
  pending_request: tool(["Handle", "Handling", "Handled", "pending questions"], "question-respond"),
  submit_output: tool(["Submit", "Submitting", "Submitted", "the result"], "thread-send"),
  queue_list: tool(["List", "Listing", "Listed", "queued messages"], "queue-list"),
  queue_read: tool(["Read", "Reading", "Read", "a queued message"], "queue-read"),
  queue_edit: tool(["Edit", "Editing", "Edited", "a queued message"], "queue-edit"),
  queue_cancel: tool(
    ["Cancel", "Canceling", "Requested cancellation of", "a queued run"],
    "queue-cancel",
  ),
  queue_reorder: tool(["Reorder", "Reordering", "Reordered", "a queued run"], "queue-reorder"),
  queue_promote_to_steer: tool(
    ["Steer with", "Steering with", "Requested steering with", "a queued message"],
    "queue-steer",
  ),
  pending_request_list: tool(["List", "Listing", "Listed", "pending questions"], "question-list"),
  pending_request_read: tool(["Read", "Reading", "Read", "pending questions"], "question-read"),
  pending_request_respond: tool(
    ["Answer", "Answering", "Answered", "pending questions"],
    "question-respond",
  ),
  thread_configuration: tool(
    ["Read", "Reading", "Read", "thread configuration"],
    "thread-configuration",
  ),
  thread_configure: tool(["Use", "Using", "Used", "thread model settings"], "thread-configure"),
  thread_transfer: tool(["Use", "Using", "Used", "thread transfers"], "thread-fork"),
  thread_fork: tool(["Fork", "Forking", "Requested a fork of", "this thread"], "thread-fork"),
  thread_merge_back: tool(
    ["Merge", "Merging", "Requested a merge of", "thread context"],
    "thread-merge",
  ),
  thread_search: tool(["Search", "Searching", "Searched", "thread content"], "thread-search"),
  thread_transfers: tool(["Read", "Reading", "Read", "thread transfers"], "thread-transfers"),
  thread_organize: tool(["Organize", "Organizing", "Organized", "a thread"], "thread-organize"),
  thread_update: tool(["Update", "Updating", "Updated", "z3code thread metadata"], "thread-update"),
  worktree_list: tool(["List", "Listing", "Listed", "workspace branches"], "worktree-list"),
  environment_read: tool(
    ["Read", "Reading", "Read", "environment preferences"],
    "environment-read",
  ),
  environment_links: tool(
    ["List", "Listing", "Listed", "linked environments"],
    "environment-links",
  ),
  environment_preferences_update: tool(
    ["Update", "Updating", "Updated", "environment preferences"],
    "environment-update",
  ),
  theme_read: tool(["Read", "Reading", "Read", "themes"], "theme-read"),
  theme_set: tool(["Set", "Setting", "Set", "the theme"], "theme-set"),
  thread_launch: tool(["Launch", "Launching", "Launched", "a project thread"], "thread-create"),
  project_list: tool(["List", "Listing", "Listed", "projects"], "project-list"),
  project_read: tool(["Read", "Reading", "Read", "a project"], "project-read"),
  project_create: tool(["Register", "Registering", "Registered", "a project"], "project-create"),
  project_update: tool(["Update", "Updating", "Updated", "a project"], "project-update"),
  project_delete: tool(["Delete", "Deleting", "Deleted", "a project"], "project-delete"),
  attachment_prepare_upload: tool(
    ["Prepare", "Preparing", "Prepared", "an attachment upload"],
    "attachment-prepare",
  ),
  attachment_discard: tool(
    ["Discard", "Discarding", "Discarded", "a pending attachment"],
    "attachment-discard",
  ),
  thread_send_attachments: tool(["Send", "Sending", "Sent", "attachments"], "attachment-send"),
  send_to_user: tool(["Send", "Sending", "Sent", "a message"], "send-to-user"),
  browser: tool(["Use", "Using", "Used", "the browser"], "browser-run", "browser"),
  browser_guide: tool(["Read", "Reading", "Read", "the browser guide"], "browser-guide", "browser"),
};

export const T3_MCP_TOOL_NAMES: ReadonlySet<string> = new Set(Object.keys(T3_MCP_TOOLS));

function normalizeT3McpToolLabel(value: string): string {
  return value.replace(/\s+(?:complete|completed)\s*$/i, "").trim();
}

// Timelines resolve every work row's tool name on each update; names repeat across updates.
// ACP titles can carry whole commands, so long labels are parsed but not kept.
const toolNameCache = new Map<string, string | null>();
const TOOL_NAME_CACHE_LIMIT = 10_000;
const TOOL_NAME_CACHE_MAX_KEY_LENGTH = 256;

function resolveT3McpToolName(value: string): string | null {
  if (value.length > TOOL_NAME_CACHE_MAX_KEY_LENGTH) return parseT3McpToolName(value);
  const cached = toolNameCache.get(value);
  if (cached !== undefined) return cached;
  const name = parseT3McpToolName(value);
  if (toolNameCache.size >= TOOL_NAME_CACHE_LIMIT) toolNameCache.clear();
  toolNameCache.set(value, name);
  return name;
}

// ACP tool prefixes vary; match loosely but require a known display-name entry.
function parseT3McpToolName(value: string): string | null {
  const label = normalizeT3McpToolLabel(value);
  const mcpMatch = /^mcp__(?<server>.+?)__(?<tool>.+)$/i.exec(label);
  if (mcpMatch?.groups) {
    const { server, tool } = mcpMatch.groups;
    return server !== undefined &&
      tool !== undefined &&
      T3_MCP_SERVER_ALIASES.has(server.toLowerCase())
      ? tool.replace(/^t3_/, "")
      : null;
  }

  const namespaceMatch =
    /^(?<server>(?:t3[-_]?code|z3code)(?:[-_]direct)?)(?:[.:/]|\s*·\s*)(?<tool>.+)$/i.exec(label);
  if (namespaceMatch?.groups) {
    return namespaceMatch.groups.tool?.replace(/^t3_/, "") ?? null;
  }

  const prefixed = /^(?:mcp[-_]{1,2})?(?:t3[-_ ]?code|z3code)(?:__|[-_.:/ ])(?<tool>.+)$/i.exec(
    label,
  );
  const candidate = (prefixed?.groups?.tool ?? label).replace(/^t3_/, "");
  if (Object.hasOwn(T3_MCP_TOOLS, candidate)) return candidate;
  // OpenCode 2 thread prefixes can contain underscores; choose the longest known tool-name suffix.
  if (!/^(?:t3-code|z3code)-/i.test(label)) return null;
  let longest: string | null = null;
  for (const tool of Object.keys(T3_MCP_TOOLS)) {
    if (label.endsWith(`_${tool}`) && tool.length > (longest?.length ?? 0)) longest = tool;
  }
  return longest;
}

export function resolveT3McpToolId(toolName: string | null | undefined): string | null {
  const name = toolName == null ? null : resolveT3McpToolName(toolName);
  return name !== null && Object.hasOwn(T3_MCP_TOOLS, name) ? name : null;
}

type SummaryInput = Readonly<Record<string, unknown>>;

const asSummaryInput = (input: unknown): SummaryInput | undefined =>
  typeof input === "object" && input !== null ? (input as SummaryInput) : undefined;

/** Action tools present each call as the single-purpose tool its action replaced. */
const ACTION_TOOLS: Readonly<Record<string, (action: string) => string | undefined>> = {
  queue: (action) => `queue_${action}`,
  pending_request: (action) => `pending_request_${action}`,
  thread_transfer: (action) =>
    ({ fork: "thread_fork", merge_back: "thread_merge_back", status: "thread_transfers" })[action],
};

/** Pass the call's input so an action tool resolves to the labels and summary of its action. */
export function resolveT3McpToolDefinition(
  toolName: string | null | undefined,
  input?: unknown,
): T3McpToolDefinition | null {
  const name = toolName == null ? null : resolveT3McpToolName(toolName);
  if (name === null || !Object.hasOwn(T3_MCP_TOOLS, name)) return null;
  const fields = asSummaryInput(input);
  const action = fields?.action;
  const actionTool = typeof action === "string" ? ACTION_TOOLS[name]?.(action) : undefined;
  return actionTool !== undefined && Object.hasOwn(T3_MCP_TOOLS, actionTool)
    ? T3_MCP_TOOLS[actionTool]!
    : T3_MCP_TOOLS[name]!;
}

/** Tools whose summary depends on which fields a call sets. */
const ACTION_SUMMARIES: Readonly<
  Record<string, (input: SummaryInput) => T3McpToolSummaryAction | undefined>
> = {
  thread_configure: ({ modelSelection }) =>
    modelSelection === undefined ? "thread-configuration" : "thread-configure",
  schedule_task: ({ scheduledTaskId }) =>
    scheduledTaskId === undefined ? "schedule-create" : "schedule-update",
};

export function resolveT3McpSummaryAction(
  toolName: string | null | undefined,
  input: unknown,
): T3McpToolSummaryAction | null {
  const definition = resolveT3McpToolDefinition(toolName, input);
  if (definition === null) return null;
  const summarize = ACTION_SUMMARIES[resolveT3McpToolName(toolName!) ?? ""];
  const fields = asSummaryInput(input);
  return (fields && summarize?.(fields)) ?? definition.summaryAction;
}

export function resolveT3McpToolPresentation(
  toolName: string | null | undefined,
  input?: unknown,
): T3McpToolPresentation | null {
  const definition = resolveT3McpToolDefinition(toolName, input);
  return definition === null ? null : { displayName: definition.displayName, logo: "t3-code" };
}
