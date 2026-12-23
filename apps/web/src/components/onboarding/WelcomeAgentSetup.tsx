import type { ServerProvider } from "@t3tools/contracts";
import { resolveProviderInstanceDisplayName as agentName } from "@t3tools/client-runtime/state/provider-instance-display";
import { T } from "gt-react";
import { CheckIcon } from "lucide-react";
import type { ReactNode } from "react";

import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";

/** Rows share one icon column, so names and checkboxes line up down the page. */
export function RowIcon({ children }: { readonly children: ReactNode }) {
  return (
    <span className="flex size-5 shrink-0 items-center justify-center text-muted-foreground">
      {children}
    </span>
  );
}

/** One agent on the Welcome page: icon, name, a detail line, and what sits at the end. */
export function AgentRowLayout({
  provider,
  detail,
  trailing,
}: {
  readonly provider: ServerProvider;
  readonly detail: ReactNode;
  readonly trailing: ReactNode;
}) {
  const name = agentName(provider);
  return (
    <div className="flex min-h-12 items-center gap-3 px-4 py-2">
      <RowIcon>
        <ProviderInstanceIcon
          driverKind={provider.driver}
          displayName={name}
          iconClassName="size-4.5"
        />
      </RowIcon>
      <div className="min-w-0 flex-1">
        <span className="block truncate text-sm text-foreground">{name}</span>
        {detail ? (
          <div className="line-clamp-2 text-xs break-words text-muted-foreground">{detail}</div>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center">{trailing}</div>
    </div>
  );
}

export function ReadyMark() {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      <CheckIcon className="size-3.5 text-success-foreground" />
      <T context="agent status">Ready</T>
    </span>
  );
}
