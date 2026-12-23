import {
  providerCompatibilityText,
  providerStatusText,
} from "@t3tools/client-runtime/contract-labels";
import type { ServerProvider } from "@t3tools/contracts";
import { T, useGT, useMessages } from "gt-react";
import { ChevronRightIcon } from "lucide-react";

import { formatProviderDriverKindLabel } from "../../providerModels";
import { Button } from "../ui/button";
import { CodeMarks } from "../ui/code-marks";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";

/** Why a provider cannot run, in the user's language; the CLI's own words are always English. */
export function useProviderUnavailableText() {
  const gt = useGT();
  return (status: ServerProvider): string => {
    const provider = status.displayName?.trim() || formatProviderDriverKindLabel(status.driver);
    if (!status.installed) return gt`${{ provider }} isn't installed`;
    if (status.auth.status === "unauthenticated") return gt`Sign in to use ${{ provider }}`;
    if (status.compatibilityAdvisory?.status === "broken") {
      return gt`This version of ${{ provider }} doesn't work with z3code`;
    }
    if (status.status === "error") return gt`${{ provider }} can't start`;
    return gt`${{ provider }} has no models to choose from`;
  };
}

export function ProviderUnavailableNotice(props: {
  status: ServerProvider;
  onSetUp: (() => void) | undefined;
}) {
  const describe = useProviderUnavailableText();
  const m = useMessages();
  const detail =
    (props.status.auth.status !== "unauthenticated" &&
      providerCompatibilityText(props.status.compatibilityAdvisory, m)) ||
    (props.status.message && providerStatusText(props.status.message, m));
  return (
    <div className="flex flex-col items-start gap-2 text-sm">
      <p role="status" className="text-foreground">
        {describe(props.status)}
      </p>
      {props.onSetUp ? (
        <Button size="sm" variant="outline" onClick={props.onSetUp}>
          <T>Open its settings</T>
        </Button>
      ) : null}
      {detail ? (
        <Collapsible className="w-full">
          <CollapsibleTrigger className="group flex h-7 items-center gap-1 rounded-md text-muted-foreground text-xs outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset pointer-coarse:h-10">
            <T context="shows the technical error">Details</T>
            <ChevronRightIcon
              aria-hidden
              className="size-3.5 transition-transform group-data-panel-open:rotate-90 motion-reduce:transition-none"
            />
          </CollapsibleTrigger>
          <CollapsiblePanel>
            <p className="wrap-anywhere select-text pb-1 text-muted-foreground text-xs">
              <CodeMarks text={detail} />
            </p>
          </CollapsiblePanel>
        </Collapsible>
      ) : null}
    </div>
  );
}
