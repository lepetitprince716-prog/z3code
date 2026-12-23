import {
  type ProviderApprovalDecision,
  type ProviderApprovalOption,
  type RuntimeRequestId,
} from "@t3tools/contracts";
import { msg, useGT, useMessages } from "gt-react";
import { memo } from "react";
import { EllipsisIcon, TriangleAlertIcon } from "lucide-react";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { composerFloatingLayerProps } from "./composerEventScope";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import type { MessageResolver, Unresolved } from "~/i18n/messages";

const DEFAULT_APPROVAL_OPTIONS = [
  { decision: "acceptForSession", label: msg("Always allow this session") },
  // Without options of its own, a provider stops the turn on this decision.
  { decision: "cancel", label: msg("Decline and stop") },
  {
    decision: "decline",
    label: msg({ context: "verb, response to an approval request" })`Decline`,
  },
  {
    decision: "accept",
    label: msg({ context: "verb, response to an approval request" })`Approve`,
  },
] satisfies ReadonlyArray<Unresolved<ProviderApprovalOption>>;

/** Provider options carry server-authored labels; only the built-in defaults are translated. */
export function approvalOptions(
  options: ReadonlyArray<ProviderApprovalOption> | undefined,
  resolve: MessageResolver,
): ReadonlyArray<ProviderApprovalOption> {
  return (
    options ??
    DEFAULT_APPROVAL_OPTIONS.map((option) => ({ ...option, label: resolve(option.label) }))
  );
}

function AnswerLabel({
  label,
  keyHint,
  keysApply,
}: {
  label: string;
  keyHint: string | null;
  keysApply: boolean;
}) {
  const hint =
    keyHint === null ? null : (
      <span aria-hidden className="font-normal text-2xs tabular-nums">
        {keyHint}
      </span>
    );
  return (
    <span className="grid min-w-0 justify-items-center">
      <span className="flex min-w-0 items-center gap-2">
        <span className="min-w-0">{label}</span>
        {keysApply && hint ? (
          <span
            data-key-hint
            className="flex @max-[420px]/composer-surface:hidden pointer-coarse:hidden"
          >
            {hint}
          </span>
        ) : null}
      </span>
      {/* Keeps the hint's room, so typing never moves one answer to where another was. */}
      {hint && !keysApply ? (
        <span
          aria-hidden
          data-label={label}
          className="invisible flex h-0 gap-2 before:content-[attr(data-label)] @max-[420px]/composer-surface:hidden pointer-coarse:hidden"
        >
          {hint}
        </span>
      ) : null}
    </span>
  );
}

export const ComposerPendingApprovalActions = memo(function ComposerPendingApprovalActions({
  requestId,
  disabled,
  options: providerOptions,
  keyHints,
  keysApply = true,
  onRespondToApproval,
}: {
  requestId: RuntimeRequestId;
  disabled: boolean;
  options: ReadonlyArray<ProviderApprovalOption> | undefined;
  keyHints: { readonly accept: string | null; readonly decline: string | null } | null;
  /** Whether the keys in the hints would answer now. */
  keysApply?: boolean;
  onRespondToApproval: (
    requestId: RuntimeRequestId,
    decision: ProviderApprovalDecision,
  ) => Promise<unknown>;
}) {
  const gt = useGT();
  const m = useMessages();
  const options = approvalOptions(providerOptions, m);
  const moreOptions = options.filter(
    (option) => option.decision !== "decline" && option.decision !== "accept",
  );
  const respond = (decision: ProviderApprovalDecision) =>
    void onRespondToApproval(requestId, decision);
  const answers = (["decline", "accept"] as const).flatMap((decision) =>
    options
      .filter((option) => option.decision === decision)
      .map((option) => {
        const button = (
          <Button
            key={option.decision}
            size="multiline-touch"
            variant={decision === "accept" ? "default" : "outline"}
            className="@max-[480px]/composer-surface:flex-1"
            disabled={disabled}
            aria-description={option.warning}
            onClick={() => respond(option.decision)}
          >
            {option.warning ? <TriangleAlertIcon className="size-3.5 shrink-0" /> : null}
            <AnswerLabel
              label={option.label}
              keyHint={keyHints?.[decision] ?? null}
              keysApply={keysApply}
            />
          </Button>
        );
        return option.warning ? (
          <SharedTooltipTrigger key={option.decision} render={button} label={option.warning} />
        ) : (
          button
        );
      }),
  );

  return (
    <>
      {moreOptions.length > 0 ? (
        <Menu>
          <MenuTrigger
            disabled={disabled}
            render={
              <Button size="icon-touch" variant="ghost" aria-label={gt`More approval options`} />
            }
          >
            <EllipsisIcon />
          </MenuTrigger>
          <MenuPopup {...composerFloatingLayerProps} side="top" align="end" width="content">
            {moreOptions.map((option) => {
              const item = (
                <MenuItem
                  key={option.decision}
                  disabled={disabled}
                  aria-description={option.warning}
                  onClick={() => respond(option.decision)}
                >
                  {option.warning ? (
                    <TriangleAlertIcon className="size-3.5 text-warning-foreground" />
                  ) : null}
                  <span className="min-w-0 whitespace-normal wrap-break-word">{option.label}</span>
                </MenuItem>
              );
              return option.warning ? (
                <SharedTooltipTrigger key={option.decision} render={item} label={option.warning} />
              ) : (
                item
              );
            })}
          </MenuPopup>
        </Menu>
      ) : null}
      {answers}
    </>
  );
});
