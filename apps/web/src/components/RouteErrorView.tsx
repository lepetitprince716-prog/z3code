import { useLocation, useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { msg, T, useGT } from "gt-react";
import { CheckIcon, ChevronRightIcon, CopyIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { APP_BASE_NAME, APP_DISPLAY_NAME, APP_VERSION } from "../branding";
import { useCopyToClipboard } from "../hooks/useCopyToClipboard";
import {
  isChunkLoadError,
  recoverFromChunkLoadError,
  reloadWhenReachable,
} from "../lib/chunkReloadGuard";
import { AppRouteModal, AppRouteModalClose } from "./AppRouteModal";
import { Button } from "./ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "./ui/collapsible";
import { StandalonePage, StandalonePageActions, StandalonePageHeader } from "./ui/standalone-page";

export function RouteErrorView(props: ErrorComponentProps) {
  return isChunkLoadError(props.error) ? <MissingPageView {...props} /> : <CrashView {...props} />;
}

/** Settings and Usage stand over a conversation, and so does what stands in for them. */
export function ModalRouteErrorView(props: ErrorComponentProps) {
  const gt = useGT();
  return (
    <AppRouteModal label={gt`This page couldn't be loaded`}>
      <div className="absolute end-3 top-3.5 z-10">
        <AppRouteModalClose />
      </div>
      <RouteErrorView {...props} />
    </AppRouteModal>
  );
}

/** The app is running, but the code of this one page did not arrive. */
function MissingPageView({ error }: ErrorComponentProps) {
  const gt = useGT();
  // Null while a reload may still bring the page, so nothing flashes before it.
  const [reachable, setReachable] = useState<boolean | null>(null);
  const [trying, setTrying] = useState(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- asks the server whether a reload can bring the page
  useEffect(() => {
    let left = false;
    void recoverFromChunkLoadError().then((outcome) => {
      if (!left && outcome !== "reloading") setReachable(outcome !== "unreachable");
    });
    return () => {
      left = true;
    };
  }, []);
  if (reachable === null) return null;
  const tryAgain = async () => {
    setTrying(true);
    if (await reloadWhenReachable()) return;
    setReachable(false);
    setTrying(false);
  };
  return (
    <StandalonePage>
      <StandalonePageHeader
        title={gt`This page couldn't be loaded`}
        description={
          reachable
            ? gt`A part of ${{ app: APP_BASE_NAME }} is missing. The rest of the app keeps working.`
            : gt`${{ app: APP_BASE_NAME }} can't be reached right now. What is open keeps working; this page needs the connection.`
        }
      />
      <StandalonePageActions>
        <Button aria-disabled={trying} onClick={trying ? undefined : () => void tryAgain()}>
          {trying ? <T>Trying…</T> : <T>Try again</T>}
        </Button>
      </StandalonePageActions>
      <ErrorDetails error={error} />
    </StandalonePage>
  );
}

function CrashView({ error }: ErrorComponentProps) {
  const router = useRouter();
  const gt = useGT();
  return (
    <StandalonePage>
      <StandalonePageHeader
        title={gt`This page ran into an error`}
        description={gt`Your threads are safe on the workstation, and agents there keep working.`}
      />
      <StandalonePageActions>
        <Button onClick={() => void router.invalidate()}>
          <T>Try again</T>
        </Button>
      </StandalonePageActions>
      <ErrorDetails error={error} />
    </StandalonePage>
  );
}

function ErrorDetails({ error }: { readonly error: unknown }) {
  const gt = useGT();
  const pathname = useLocation({ select: (location) => location.pathname });
  const report = errorReport(error, pathname);
  const { copyToClipboard, isCopied } = useCopyToClipboard({
    target: {
      target: "error-report",
      failureMessage: msg("Couldn't copy error report to the clipboard."),
    },
  });

  return (
    <Collapsible className="mt-6">
      <CollapsibleTrigger className="group flex min-h-9 items-center gap-1.5 rounded-md text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
        <T>Error details</T>
        <ChevronRightIcon
          aria-hidden
          className="size-3.5 transition-transform duration-120 group-data-panel-open:rotate-90 motion-reduce:transition-none"
        />
      </CollapsibleTrigger>
      <CollapsiblePanel>
        <pre className="mt-2 mb-3 max-h-64 overflow-auto rounded-lg bg-muted p-3 font-mono text-xs whitespace-pre-wrap [overflow-wrap:anywhere] text-muted-foreground select-text">
          {report}
        </pre>
        <Button size="sm" variant="outline" onClick={() => copyToClipboard(report)}>
          {isCopied ? <CheckIcon /> : <CopyIcon />}
          {isCopied ? gt`Copied` : gt`Copy error`}
        </Button>
      </CollapsiblePanel>
    </Collapsible>
  );
}

function errorDetails(error: unknown): string {
  if (error instanceof Error) {
    return error.stack ?? error.message;
  }

  if (typeof error === "string") {
    return error;
  }

  try {
    return JSON.stringify(error, null, 2);
  } catch {
    // oxlint-disable-next-line t3code/no-untranslated-copy -- error report pasted into bug reports
    return "No additional error details are available.";
  }
}

const MAX_ERROR_CAUSE_DEPTH = 5;

// Use only pathname to keep query tokens off the clipboard.
function errorReport(error: unknown, pathname: string): string {
  const lines = [
    `${APP_DISPLAY_NAME} ${APP_VERSION}`,
    `Path: ${pathname}`,
    `Time: ${new Date().toISOString()}`,
    "",
    errorDetails(error),
  ];
  let cause = error instanceof Error ? error.cause : undefined;
  for (let depth = 0; cause !== undefined && depth < MAX_ERROR_CAUSE_DEPTH; depth += 1) {
    lines.push("", "Caused by:", errorDetails(cause));
    cause = cause instanceof Error ? cause.cause : undefined;
  }
  return lines.join("\n");
}
