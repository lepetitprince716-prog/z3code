import { useAtomValue } from "@effect/atom-react";
import { handoffIsDone } from "@t3tools/contracts";
import type {
  EnvironmentId,
  ThreadId,
  WorkstationHandoff,
  HandoffUpdate,
} from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { ArrowDownLeftIcon, ArrowUpRightIcon, ChevronDownIcon } from "lucide-react";
import { useState } from "react";

import { useEnvironment } from "../../state/environments";
import {
  openWorkstationDialog,
  peerLinkEnvironment,
  useLinkedEnvironments,
} from "../../state/peerLinks";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";

export function WorkstationCard({
  environmentId,
  threadId,
  handoff,
  local,
  onOpenThread,
}: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly handoff: WorkstationHandoff;
  readonly local: boolean;
  readonly onOpenThread: (threadId: ThreadId, environmentId: EnvironmentId) => void;
}) {
  const gt = useGT();
  const { card, direction, updates, targetThreadId } = handoff;
  const incoming = direction === "incoming";
  const remoteId = incoming ? card.from.environmentId : card.to.environmentId;
  const remoteThread = incoming ? card.from.threadId : targetThreadId;
  const remote = useEnvironment(remoteId);
  const names = useLinkedEnvironments(environmentId, remoteId);
  const name = remote?.label ?? names.get(remoteId) ?? remoteId;
  const allowed = useAtomValue(peerLinkEnvironment.decideHandoff.permissionAtom(environmentId));
  const decide = useAtomCommand(peerLinkEnvironment.decideHandoff, "send to workstation");
  const [pending, setPending] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const labels = {
    running: gt`Running`,
    blocked: gt`Blocked`,
    returned: gt`Returned`,
    declined: gt`Declined`,
    cancelled: gt`Cancelled`,
  } satisfies Record<HandoffUpdate["status"], string>;
  const latest = updates.at(-1);
  const editable = direction === "draft" && local && allowed;
  const status = latest
    ? labels[latest.status]
    : direction === "draft"
      ? gt`Draft`
      : direction === "discarded"
        ? gt`Discarded`
        : incoming
          ? gt`Received`
          : card.kind === "handoff"
            ? gt`Handed off`
            : gt`Dispatched`;
  const Icon = incoming ? ArrowDownLeftIcon : ArrowUpRightIcon;
  async function send() {
    setPending(true);
    await decide({ environmentId, input: { threadId, cardId: card.id, action: "send" } });
    setPending(false);
  }
  const fields = [
    [gt`Current state`, card.brief.currentState],
    [gt`Decisions`, card.brief.decisions],
    [gt`Blockers`, card.brief.blockers],
    [gt`Next steps`, card.brief.nextSteps],
  ] as const;
  return (
    <div
      data-v2-item-type="workstation_handoff"
      className="my-2 min-w-0 rounded-xl border border-border bg-card text-sm"
    >
      <div className="flex flex-wrap items-center gap-2 px-3 py-2">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0">
            <span
              className={
                expanded
                  ? "block whitespace-pre-wrap wrap-anywhere font-medium"
                  : "block truncate font-medium"
              }
            >
              {card.brief.goal}
            </span>
            <span className="block truncate text-xs text-muted-foreground">
              {name} · {status}
            </span>
          </span>
          <ChevronDownIcon
            aria-hidden
            className={expanded ? "size-3.5 shrink-0 rotate-180" : "size-3.5 shrink-0"}
          />
        </button>
        {editable ? (
          <>
            <Button
              variant="ghost"
              size="sm"
              disabled={pending}
              onClick={() =>
                openWorkstationDialog({ thread: { threadId, environmentId }, draft: card })
              }
            >
              <T>Edit</T>
            </Button>
            <Button size="sm" disabled={pending} onClick={() => void send()}>
              {card.kind === "dispatch" ? gt`Dispatch` : gt`Hand off`}
            </Button>
          </>
        ) : remoteThread && remote?.connection.phase === "connected" ? (
          <Button variant="outline" size="sm" onClick={() => onOpenThread(remoteThread, remoteId)}>
            <T>Open thread</T>
          </Button>
        ) : null}
      </div>
      {expanded ? (
        <div className="space-y-2 border-t border-border px-3 py-3 wrap-anywhere">
          <div className="text-xs text-muted-foreground">
            {card.from.providerInstanceId} · {card.from.model} →{" "}
            {latest
              ? `${latest.author.providerInstanceId} · ${latest.author.model}`
              : (card.to.model ?? gt`Workstation default`)}
            {remoteThread && remote?.connection.phase !== "connected" ? (
              <p>
                {name} · {remoteThread}
              </p>
            ) : null}
            {direction === "outgoing" && card.kind === "dispatch" && !handoffIsDone(handoff) ? (
              <p className="mt-1">
                <T>
                  Results arrive automatically. If the connection drops, retries can be up to five
                  minutes apart.
                </T>
              </p>
            ) : null}
            {card.task ? (
              <p>
                {card.task.home} · {card.task.id}
              </p>
            ) : null}
          </div>
          {fields.map(([title, value]) =>
            value ? (
              <div key={title}>
                <p className="text-xs text-muted-foreground">{title}</p>
                <p className="whitespace-pre-wrap">{value}</p>
              </div>
            ) : null,
          )}
          <References record={card} />
          {updates.map((update) => (
            <div key={update.revision} className="space-y-1 border-t border-border pt-2">
              <p className="text-xs text-muted-foreground">
                {labels[update.status]} · {update.author.providerInstanceId} · {update.author.model}
              </p>
              <p className="whitespace-pre-wrap">{update.note}</p>
              <References record={update} />
            </div>
          ))}
        </div>
      ) : latest?.note ? (
        <p className="truncate px-3 pb-2 text-muted-foreground">{latest.note}</p>
      ) : null}
    </div>
  );
}

function References({ record }: { readonly record: Pick<HandoffUpdate, "pointers" | "refs"> }) {
  return (
    <>
      {record.pointers?.map(({ environmentId, path }) => (
        <p key={environmentId + path} className="font-mono text-xs">
          {environmentId}: {path}
        </p>
      ))}
      {record.refs?.map(({ repository, ref }) => (
        <p key={repository + ref} className="font-mono text-xs">
          {repository} · {ref}
        </p>
      ))}
    </>
  );
}
