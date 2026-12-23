import type { ModelSelection, ServerProvider } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { CircleAlertIcon } from "lucide-react";

import { isProviderUnusable } from "../../providerInstances";
import { InlineButton } from "../ui/button";
import { useProviderUnavailableText } from "./ProviderUnavailableNotice";

/**
 * The provider a new thread would have used but cannot. A provider the user chose as default counts
 * whenever it is not ready; the first in the list counts only once it is set up and then fails, or
 * every install without that CLI would carry the note.
 */
export function unavailableDefaultProvider(input: {
  readonly providers: ReadonlyArray<ServerProvider>;
  /** What the thread points at, such as the model used last. */
  readonly requestedInstanceId?: ServerProvider["instanceId"] | null | undefined;
  readonly defaultSelection: ModelSelection | null;
  readonly usedInstanceId: ServerProvider["instanceId"] | null;
}): ServerProvider | null {
  if (input.usedInstanceId === null) return null;
  const requested = input.providers.find(
    (entry) =>
      entry.instanceId === input.requestedInstanceId && entry.instanceId !== input.usedInstanceId,
  );
  if (requested && isProviderUnusable(requested)) return requested;
  const chosen = input.defaultSelection?.instanceId;
  const provider =
    chosen === undefined
      ? input.providers.find((entry) => entry.enabled)
      : input.providers.find((entry) => entry.instanceId === chosen);
  if (
    !provider ||
    provider.instanceId === input.usedInstanceId ||
    provider.awaitingFirstCheck ||
    (provider.status === "ready" && provider.installed)
  ) {
    return null;
  }
  if (chosen === undefined && (!provider.installed || provider.status !== "error")) return null;
  return provider;
}

/** One line under a new thread's composer: which agent cannot run, what takes over, and the fix. */
export function DraftProviderNote(props: {
  provider: ServerProvider;
  /** The agent that takes over; null while the thread still points at the broken one. */
  usedProviderName: string | null;
  onOpenSettings: () => void;
}) {
  const gt = useGT();
  const describe = useProviderUnavailableText();
  const reason = describe(props.provider);
  return (
    <p className="pointer-events-auto flex flex-wrap items-center justify-center gap-x-2 gap-y-1 px-4 text-center text-muted-foreground text-sm">
      <span className="inline-flex items-center gap-1.5">
        <CircleAlertIcon aria-hidden className="size-3.5 shrink-0" />
        {props.usedProviderName === null
          ? reason
          : gt`${{ reason }}. Using ${{ provider: props.usedProviderName }} instead.`}
      </span>
      <InlineButton touchTarget="padded" onClick={props.onOpenSettings}>
        <T context="opens the settings of the provider that cannot start">Settings</T>
      </InlineButton>
    </p>
  );
}
