import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type {
  AgentToolsListInput,
  EnvironmentId,
  McpServerAllowlist,
  ProjectId,
  ThreadId,
} from "@t3tools/contracts";
import { T, useGT, useMessages } from "gt-react";
import { useState } from "react";

import { type DraftId, useComposerDraftStore } from "../../composerDraftStore";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { environmentThreadShells, threadEnvironment } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { Checkbox } from "../ui/checkbox";
import { Input } from "../ui/input";
import { toastManager } from "../ui/toast";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { ThreadDetailsSection } from "./ThreadDetailsSection";

type Mode = "all" | "only" | "none";

function parseMcpServerNames(text: string): McpServerAllowlist {
  return [
    ...new Set(
      text
        .split(",")
        .map((name) => name.trim())
        .filter((name) => name.length > 0),
    ),
  ];
}

interface ThreadMcpServersPanelProps {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly projectId: ProjectId;
  readonly draftId?: DraftId;
}

/** Which MCP servers from the agent CLI's own configuration a thread starts. Codex only. */
export function ThreadMcpServersPanel(props: ThreadMcpServersPanelProps) {
  if (props.draftId) return <DraftMcpServers {...props} draftId={props.draftId} />;
  return <ExistingThreadMcpServers {...props} />;
}

function DraftMcpServers(props: ThreadMcpServersPanelProps & { readonly draftId: DraftId }) {
  const allowlist = useComposerDraftStore(
    (store) => store.getDraftSession(props.draftId)?.mcpServerAllowlist ?? null,
  );
  return <ThreadMcpServersControl key={props.draftId} {...props} allowlist={allowlist} />;
}

function ExistingThreadMcpServers(props: ThreadMcpServersPanelProps) {
  // Two fields, so streaming shell updates do not re-render the block.
  const shellAtom = environmentThreadShells.threadShellAtom(
    scopeThreadRef(props.environmentId, props.threadId),
  );
  const instanceId = useAtomValue(shellAtom, (shell) => shell?.source.providerInstanceId);
  const allowlist = useAtomValue(shellAtom, (shell) => shell?.source.mcpServerAllowlist ?? null);
  const driver = useAtomValue(
    serverEnvironment.providersValueAtom(props.environmentId),
    (providers) => providers?.find((provider) => provider.instanceId === instanceId)?.driver,
  );
  if (driver !== "codex") return null;
  return (
    <ThreadMcpServersControl
      key={`${props.environmentId}:${props.threadId}`}
      {...props}
      allowlist={allowlist}
    />
  );
}

function ConfiguredServers(props: {
  readonly environmentId: EnvironmentId;
  readonly input: AgentToolsListInput;
  readonly selected: McpServerAllowlist;
  readonly onChange: (names: McpServerAllowlist) => void;
}) {
  const inventory = useEnvironmentQuery(
    serverEnvironment.agentMcpServers({ environmentId: props.environmentId, input: props.input }),
    useMessages(),
  );
  const names = new Set(
    inventory.data?.servers
      .filter(
        (server) =>
          server.name !== "z3code" &&
          server.sources.some((source) => source.driver === "codex" && !source.disabled),
      )
      .map((server) => server.name),
  );
  if (!names.size) return null;
  return (
    <div className="flex max-h-36 flex-col gap-1 overflow-y-auto">
      {[...names].sort().map((name) => (
        <label key={name} className="flex items-center gap-2 py-1 text-xs">
          <Checkbox
            checked={props.selected.includes(name)}
            onCheckedChange={(checked) =>
              props.onChange(
                checked
                  ? [...props.selected, name]
                  : props.selected.filter((item) => item !== name),
              )
            }
          />
          <span className="break-all">{name}</span>
        </label>
      ))}
    </div>
  );
}

function ThreadMcpServersControl(
  props: ThreadMcpServersPanelProps & { readonly allowlist: McpServerAllowlist | null },
) {
  const gt = useGT();
  const m = useMessages();
  const saved: Mode =
    props.allowlist === null ? "all" : props.allowlist.length === 0 ? "none" : "only";
  const [editing, setEditing] = useState<string | null>(null);
  const mode = editing === null ? saved : "only";
  const names = editing ?? props.allowlist?.join(", ") ?? "";
  const setAllowlist = useOrchestrationCommand(threadEnvironment.setMcpServerAllowlist, {
    reportFailure: false,
  });

  const save = async (mcpServerAllowlist: McpServerAllowlist | null) => {
    if (props.draftId) {
      useComposerDraftStore.getState().setDraftThreadContext(props.draftId, { mcpServerAllowlist });
      return;
    }
    const result = await setAllowlist({
      environmentId: props.environmentId,
      input: { threadId: props.threadId, mcpServerAllowlist },
    });
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      setEditing(null);
      toastManager.add({
        type: "error",
        title: gt`Could not change MCP servers`,
        description:
          thrownErrorMessage(squashAtomCommandFailure(result), m) ??
          gt`Check the connection and try again.`,
      });
    }
  };

  const choose = (selected: McpServerAllowlist) => {
    // An empty selection starts no configured servers, even if the chooser is still open.
    setEditing(selected.length === 0 ? "" : null);
    if (selected.join(",") !== props.allowlist?.join(",")) void save(selected);
  };

  const saveNames = () => {
    if (editing !== null) choose(parseMcpServerNames(editing));
  };

  return (
    <ThreadDetailsSection
      headingId="thread-details-mcp-servers-heading"
      title={gt({ context: "thread details section: MCP servers the agent starts" })`MCP servers`}
    >
      <div className="flex flex-col gap-2 px-2.5">
        <ToggleGroup
          aria-label={gt`MCP servers this thread starts`}
          variant="segmented"
          value={[mode]}
          onValueChange={(next) => {
            const value = next[0];
            if (value !== "all" && value !== "only" && value !== "none") return;
            if (value === "only") {
              if (mode !== "only") choose([]);
              return;
            }
            setEditing(null);
            if (value === "all" && saved !== "all") void save(null);
            if (value === "none" && saved !== "none") void save([]);
          }}
        >
          <Toggle value="all">
            <T context="MCP servers: every configured one">All</T>
          </Toggle>
          <Toggle value="only">
            <T context="MCP servers: only the named ones">Only</T>
          </Toggle>
          <Toggle value="none">
            <T context="MCP servers: none of the configured ones">None</T>
          </Toggle>
        </ToggleGroup>
        {mode === "only" ? (
          <>
            <ConfiguredServers
              environmentId={props.environmentId}
              input={props.draftId ? { projectId: props.projectId } : { threadId: props.threadId }}
              selected={parseMcpServerNames(names)}
              onChange={choose}
            />
            <Input
              size="sm"
              aria-label={gt`MCP server names, separated by commas`}
              placeholder={gt`Names, separated by commas`}
              value={names}
              onChange={(event) => setEditing(event.target.value)}
              onBlur={saveNames}
              onKeyDown={(event) => {
                if (event.key === "Enter") saveNames();
              }}
            />
          </>
        ) : null}
        <p className="text-2xs text-muted-foreground">
          <T>
            From the Codex configuration. z3code's own tools stay on. Applies from the next turn.
          </T>
        </p>
      </div>
    </ThreadDetailsSection>
  );
}
