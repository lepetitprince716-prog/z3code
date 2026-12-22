import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { resolveProviderInstanceDisplayName } from "@t3tools/client-runtime/state/provider-instance-display";
import { CircleAlertIcon, GitBranchIcon } from "lucide-react";
import { useGT } from "gt-react";

import type { useProject } from "~/state/entities";
import { useEnvironmentProviders } from "~/state/environments";
import { getTriggerDisplayModelName } from "./chat/providerIconUtils";
import { ProviderInstanceIcon } from "./chat/ProviderInstanceIcon";
import { ProjectFavicon } from "./ProjectFavicon";
import { ThreadHoverCard, ThreadHoverCardLine } from "./ThreadHoverCard";
import { MiddleTruncate } from "./ui/middle-truncate";

type ChipProject = NonNullable<ReturnType<typeof useProject>>;

export function ThreadChipHoverCard(props: {
  title: string;
  project: ChipProject | null;
  shell: EnvironmentThreadShell | null;
  unreadable: boolean;
}) {
  const gt = useGT();
  const { shell } = props;
  const providers = useEnvironmentProviders();
  const instanceId = shell
    ? (shell.runtime?.providerInstanceId ?? shell.modelSelection.instanceId)
    : null;
  const provider =
    shell && instanceId
      ? (providers.get(shell.environmentId)?.find((entry) => entry.instanceId === instanceId) ??
        null)
      : null;
  const model = shell
    ? provider?.models.find((entry) => entry.slug === shell.modelSelection.model)
    : undefined;
  const modelLabel = model
    ? getTriggerDisplayModelName(model, provider?.driver)
    : shell?.modelSelection.model.trim();
  return (
    <ThreadHoverCard title={props.title}>
      {props.project ? (
        <ThreadHoverCardLine
          icon={<ProjectFavicon project={props.project} className="size-3.5 shrink-0" />}
        >
          {props.project.title}
        </ThreadHoverCardLine>
      ) : null}
      {shell?.branch ? (
        <ThreadHoverCardLine icon={<GitBranchIcon aria-hidden />}>
          <MiddleTruncate value={shell.branch} className="flex" />
        </ThreadHoverCardLine>
      ) : null}
      {provider && modelLabel ? (
        <ThreadHoverCardLine
          icon={
            <ProviderInstanceIcon
              driverKind={provider.driver}
              displayName={resolveProviderInstanceDisplayName(provider)}
              iconClassName="size-3.5 shrink-0"
            />
          }
        >
          {modelLabel}
        </ThreadHoverCardLine>
      ) : null}
      {props.unreadable ? (
        <ThreadHoverCardLine wraps icon={<CircleAlertIcon aria-hidden />}>
          {gt`On another workstation, so this workstation's agent can't read it. Remove it or switch back to send.`}
        </ThreadHoverCardLine>
      ) : null}
    </ThreadHoverCard>
  );
}
