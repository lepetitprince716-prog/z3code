import { useAtomValue } from "@effect/atom-react";
import { resolveProviderSkillSourceKind } from "@t3tools/client-runtime/providerSkills";
import {
  AuthProvidersManageScope,
  type AgentMcpServerSource,
  type EnvironmentId,
  type ProjectId,
} from "@t3tools/contracts";
import { workspaceRelativeFilePath } from "@t3tools/shared/path";
import { T, useGT, useMessages } from "gt-react";
import { type ReactNode, useState } from "react";

import { cn } from "../../lib/utils";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useEnvironmentScope } from "../../state/session";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { McpServerIcon } from "../McpServerIcon";
import { Button } from "../ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Spinner } from "../ui/spinner";
import { providerClients } from "./providerDriverMeta";
import { scopedSettingsTargetMember } from "./scopedSettings";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";
import { useSettingsScope } from "./SettingsScopeContext";
import {
  formatAgentSourcesCompact,
  formatAgentSourcesDetail,
  sortAgentMcpServers,
} from "./toolsSettings.logic";

const AGENT_GRID =
  "@min-[42rem]/tools-table:grid @min-[42rem]/tools-table:grid-cols-[13rem_minmax(0,1fr)_minmax(9rem,11.5rem)]";
const SUBGRID_ROW =
  "@min-[42rem]/tools-table:col-span-full @min-[42rem]/tools-table:grid-cols-subgrid @min-[42rem]/tools-table:gap-x-4";

export function ToolsSettingsPanel() {
  const gt = useGT();
  const { environment } = useSettingsScope();
  if (environment === null) {
    return (
      <SettingsPageContainer>
        <SettingsSection id="mcp-servers" title={gt`MCP servers`}>
          {null}
        </SettingsSection>
      </SettingsPageContainer>
    );
  }
  return (
    <ToolsSections key={environment.environmentId} environmentId={environment.environmentId} />
  );
}

function ToolsSections({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const canManage = useEnvironmentScope(environmentId, AuthProvidersManageScope);
  const { scope, target } = useSettingsScope();
  const project = target && scopedSettingsTargetMember(scope, target);
  return (
    <SettingsPageContainer>
      {canManage ? (
        <AgentMcpServerRows environmentId={environmentId} projectId={project?.id} />
      ) : null}
      {canManage && project ? (
        <ProjectSkills environmentId={environmentId} cwd={project.workspaceRoot} />
      ) : null}
    </SettingsPageContainer>
  );
}

function ProjectSkills({
  environmentId,
  cwd,
}: {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
}) {
  const gt = useGT();
  const providers = useAtomValue(serverEnvironment.providersValueAtom(environmentId));
  const rows = providers?.flatMap((provider) => {
    if (!provider.enabled) return [];
    const snapshot = provider.workspaceSnapshots?.find((entry) => entry.cwd === cwd);
    const agent =
      provider.displayName ?? providerClients.get(provider.driver)?.label ?? provider.instanceId;
    return (snapshot?.skills ?? []).flatMap((skill) => {
      const source = resolveProviderSkillSourceKind(skill);
      if (!skill.enabled || (source !== "project" && source !== "repo")) return [];
      return (
        <SettingsRow
          key={`${provider.instanceId}:${skill.path}:${skill.name}`}
          title={skill.name}
          description={
            <ConfigFiles
              summary={workspaceRelativeFilePath(skill.path, cwd) ?? skill.path}
              detail={skill.path}
            />
          }
          status={agent}
        />
      );
    });
  });
  return (
    <SettingsSection id="project-skills" title={gt`Project skills`}>
      {rows?.length ? (
        rows
      ) : (
        <SettingsRow
          title={<T>No project skills reported</T>}
          description={
            <T>Some agents list skills only after you start a session in this checkout.</T>
          }
        />
      )}
    </SettingsSection>
  );
}

function ConfigFiles({ summary, detail }: { readonly summary: string; readonly detail: string }) {
  return (
    <SharedTooltipTrigger
      render={<span className="block truncate font-mono text-xs leading-5 text-muted-foreground" />}
      label={detail}
      align="start"
      variant="code"
    >
      {summary}
    </SharedTooltipTrigger>
  );
}

function AgentMcpServerRows({
  environmentId,
  projectId,
}: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId | undefined;
}) {
  const gt = useGT();
  const query = useEnvironmentQuery(
    serverEnvironment.agentMcpServers({ environmentId, input: { projectId } }),
    useMessages(),
  );
  const [agentFilter, setAgentFilter] = useState<string>("all");
  const section = (children: ReactNode, filter?: ReactNode) => (
    <SettingsSection id="mcp-servers" title={gt`MCP servers`} headerAction={filter}>
      {children}
    </SettingsSection>
  );
  if (query.data === null) {
    return section(
      query.error === null ? (
        <SettingsRow
          title={
            <span className="inline-flex items-center gap-2">
              <Spinner size="sm" tone="muted" />
              <T>Reading your agents' configs…</T>
            </span>
          }
          role="status"
          aria-live="polite"
          aria-busy="true"
        />
      ) : (
        <SettingsRow
          title={<T>Couldn't read your agents' configs</T>}
          description={<span role="alert">{query.error}</span>}
          control={
            <Button variant="outline" size="sm" onClick={() => query.refresh()}>
              <T>Try again</T>
            </Button>
          }
        />
      ),
    );
  }
  // The agents found, once each, in the order they first appear.
  const agents = [
    ...new Map(
      query.data.servers
        .flatMap((server) => server.sources)
        .map((source) => [source.driver, source]),
    ).values(),
  ];
  const shown = agents.some((source) => source.driver === agentFilter) ? agentFilter : "all";
  const servers = sortAgentMcpServers(
    query.data.servers.filter(
      (server) => shown === "all" || server.sources.some((source) => source.driver === shown),
    ),
  );
  if (servers.length === 0) {
    return section(
      <SettingsRow
        title={<T>No MCP servers found</T>}
        description={<T>No configured provider names one in its configuration.</T>}
      />,
    );
  }
  const filter =
    agents.length < 2 ? undefined : (
      <Select
        value={shown}
        onValueChange={(value) => {
          if (value !== null) setAgentFilter(value);
        }}
      >
        <SelectTrigger aria-label={gt`Show servers from`} className="min-w-40" size="sm">
          <SelectValue>
            {shown === "all" ? (
              <T>All agents</T>
            ) : (
              <AgentOption source={agents.find((source) => source.driver === shown)} />
            )}
          </SelectValue>
        </SelectTrigger>
        <SelectPopup>
          <SelectItem value="all">
            <T>All agents</T>
          </SelectItem>
          {agents.map((source) => (
            <SelectItem key={source.driver} value={source.driver}>
              <AgentOption source={source} />
            </SelectItem>
          ))}
        </SelectPopup>
      </Select>
    );

  return section(
    <div className="@container/tools-table">
      <div className={AGENT_GRID}>
        <div
          aria-hidden
          className={cn(
            "hidden border-b border-border/50 px-4 py-2 text-xs font-normal text-muted-foreground/75 first:rounded-t-xl @min-[42rem]/tools-table:grid @min-[42rem]/tools-table:items-center",
            SUBGRID_ROW,
          )}
        >
          <span>
            <T context="table column heading for MCP server name">Server</T>
          </span>
          <span>
            <T>Configuration file</T>
          </span>
          <span>
            <T context="table column heading for which agents configure an MCP server">From</T>
          </span>
        </div>
        {servers.map((server, index) => {
          const disabled = server.sources.every((source) => source.disabled);
          const quiet = disabled || server.transportKind === "sse";
          const compactSources = formatAgentSourcesCompact(server.sources);
          const detailSources = formatAgentSourcesDetail(server.sources);
          const files = server.sources.map(
            ({ file, project }) => workspaceRelativeFilePath(file, project) ?? file,
          );
          const summary = [...new Set(files)].join(", ");
          return (
            <div
              key={`${server.name}\n${server.sources.map((source) => `${source.file}:${source.project ?? ""}`).join("\n")}`}
              className={cn(
                "grid min-h-10.5 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 px-4 py-2 transition-colors last:rounded-b-xl hover:bg-muted/25 @min-[42rem]/tools-table:py-1.5",
                SUBGRID_ROW,
                index > 0 ? "border-t border-border/50" : "@max-[42rem]/tools-table:rounded-t-xl",
              )}
            >
              <div className="min-w-0">
                <McpServerTitle
                  name={server.name}
                  command={server.transportKind === "stdio"}
                  dimmed={quiet}
                />
              </div>

              <div className="col-start-1 row-start-2 min-w-0 @min-[42rem]/tools-table:col-start-2 @min-[42rem]/tools-table:row-start-1">
                <ConfigFiles summary={summary} detail={detailSources} />
                {quiet ? (
                  <span className="block truncate text-xs leading-5 text-muted-foreground">
                    {disabled ? <T>Disabled</T> : <T>SSE transport</T>}
                  </span>
                ) : null}
              </div>

              <div className="col-start-1 row-start-3 min-w-0 @min-[42rem]/tools-table:col-start-3 @min-[42rem]/tools-table:row-start-1">
                <SharedTooltipTrigger
                  render={
                    <span
                      tabIndex={0}
                      className="inline-flex max-w-full cursor-default items-center gap-1.5 rounded-xs text-xs leading-5 text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    />
                  }
                  label={detailSources}
                  className="whitespace-pre-line"
                >
                  <AgentIcons sources={server.sources} dimmed={quiet} />
                  <span className="truncate">{compactSources}</span>
                </SharedTooltipTrigger>
              </div>
            </div>
          );
        })}
      </div>
    </div>,
    filter,
  );
}

function McpServerTitle({
  name,
  command,
  dimmed = false,
}: {
  readonly name: string;
  readonly command: boolean;
  readonly dimmed?: boolean;
}) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <McpServerIcon command={command} className={cn("size-4", dimmed && "opacity-55")} />
      <SharedTooltipTrigger
        render={
          <span
            className={cn(
              "min-w-0 truncate text-sm leading-5 font-medium",
              dimmed ? "text-muted-foreground" : "text-foreground",
            )}
          />
        }
        label={name}
        align="start"
      >
        {name}
      </SharedTooltipTrigger>
    </span>
  );
}

/** The agents whose configs name a server, once each; their names follow in the text. */
function AgentIcons({
  sources,
  dimmed = false,
}: {
  readonly sources: ReadonlyArray<AgentMcpServerSource>;
  readonly dimmed?: boolean;
}) {
  const agents = [...new Map(sources.map((source) => [source.driver, source])).values()];
  return (
    <span
      aria-hidden
      className={cn("inline-flex shrink-0 items-center gap-1", dimmed && "opacity-60")}
    >
      {agents.map((source) => (
        <ProviderInstanceIcon
          key={source.driver}
          driverKind={source.driver}
          displayName={source.agent}
          badgeContent="none"
          iconClassName="size-3.5"
        />
      ))}
    </span>
  );
}

/** An agent with its logo, as the filter lists it. */
function AgentOption({ source }: { readonly source: AgentMcpServerSource | undefined }) {
  if (source === undefined) return null;
  return (
    <span className="inline-flex items-center gap-2">
      <ProviderInstanceIcon
        driverKind={source.driver}
        displayName={source.agent}
        badgeContent="none"
        iconClassName="size-3.5"
      />
      {source.agent}
    </span>
  );
}
