import { useAtomValue } from "@effect/atom-react";
import { resolveProviderSkillSourceKind } from "@t3tools/client-runtime/providerSkills";
import {
  AuthProvidersManageScope,
  type AgentMcpServer,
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
import { providerClients } from "./providerDriverMeta";
import { scopedSettingsTargetMember } from "./scopedSettings";
import { SettingsEmpty } from "./SettingsEmpty";
import { SettingsFoldedText } from "./SettingsFold";
import { SettingsPageContainer, SettingsSection } from "./settingsLayout";
import { SettingsListRow } from "./SettingsListRow";
import { SettingsLongList } from "./SettingsLongList";
import { useSettingsScope } from "./SettingsScopeContext";
import {
  formatAgentSourcesCompact,
  formatAgentSourcesDetail,
  sortAgentMcpServers,
} from "./toolsSettings.logic";

export function ToolsSettingsPanel() {
  const gt = useGT();
  const { environment } = useSettingsScope();
  if (environment === null) {
    return (
      <SettingsPageContainer>
        <SettingsSection id="mcp-servers" title={gt`MCP servers`} hideTitle>
          <SettingsEmpty title={gt`Connect a workstation to see its tools.`} />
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
        <SettingsListRow
          key={`${provider.instanceId}:${skill.path}:${skill.name}`}
          title={skill.name}
          subtitle={`${agent} · ${workspaceRelativeFilePath(skill.path, cwd) ?? skill.path}`}
        />
      );
    });
  });
  return (
    <SettingsSection id="project-skills" title={gt`Project skills`}>
      {rows?.length ? (
        <SettingsLongList rows={rows} />
      ) : (
        <SettingsEmpty
          title={gt`No project skills reported`}
          description={gt`Some agents list skills only after you start a session in this checkout.`}
        />
      )}
    </SettingsSection>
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
        <SettingsEmpty role="status" title={gt`Reading your agents' configs…`} />
      ) : (
        <SettingsEmpty title={gt`Couldn't read your agents' configs`}>
          <SettingsFoldedText summary={gt`Details`}>{query.error}</SettingsFoldedText>
          <Button variant="outline" size="sm" onClick={() => query.refresh()}>
            <T>Try again</T>
          </Button>
        </SettingsEmpty>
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
      <SettingsEmpty
        title={gt`No MCP servers found`}
        description={gt`Servers you add to an agent's own configuration show up here.`}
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
    <SettingsLongList
      rows={servers.map((server) => (
        <McpServerRow
          key={`${server.name}\n${server.sources.map((source) => `${source.file}:${source.project ?? ""}`).join("\n")}`}
          server={server}
        />
      ))}
    />,
    filter,
  );
}

function McpServerRow({ server }: { readonly server: AgentMcpServer }) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const disabled = server.sources.every((source) => source.disabled);
  return (
    <SettingsListRow
      icon={<McpServerIcon command={server.transportKind === "stdio"} className="size-4" />}
      title={server.name}
      dimmed={disabled}
      subtitle={[
        formatAgentSourcesCompact(server.sources),
        disabled
          ? gt({ context: "an MCP server switched off in the agent's configuration" })`Disabled`
          : server.transportKind === "sse"
            ? gt`SSE transport`
            : null,
      ]
        .filter(Boolean)
        .join(" · ")}
      expanded={open}
      onOpen={() => setOpen((current) => !current)}
      detail={
        open ? (
          <p className="text-xs wrap-anywhere whitespace-pre-line text-muted-foreground select-text">
            {formatAgentSourcesDetail(server.sources)}
          </p>
        ) : null
      }
    >
      <AgentIcons sources={server.sources} dimmed={disabled} />
    </SettingsListRow>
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
