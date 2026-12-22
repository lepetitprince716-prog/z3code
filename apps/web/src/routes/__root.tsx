import { type ServerLifecycleWelcomePayload } from "@t3tools/contracts";
import { scopedProjectKey, scopeProjectRef } from "@t3tools/client-runtime/environment";
import {
  Outlet,
  Link,
  createRootRoute,
  type ErrorComponentProps,
  useLocation,
  useNavigate,
  useRouter,
} from "@tanstack/react-router";
import { msg, T, useGT } from "gt-react";
import { CheckIcon, ChevronRightIcon, CopyIcon } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { APP_BASE_NAME, APP_DISPLAY_NAME, APP_VERSION } from "../branding";
import { AppSidebarLayout } from "../components/AppSidebarLayout";
import { CommandPalette } from "../components/CommandPalette";
import { CustomSnoozeDialogHost } from "../components/LazyRootDialogs";
import { ThreadGroupDialogHost } from "../components/ThreadGroupDialog";
import { TasksDialogHost } from "../components/tasks/TasksDialog";
import { ThreadWorkspaceDialogHost } from "../components/chat/ThreadWorkspaceDialog";
import { WorkstationDialogHost } from "../components/chat/WorkstationDialog";
import { ConfirmDialogHost } from "../components/ConfirmDialogHost";
import { WorktreeLayoutApprovalDialogHost } from "../components/WorktreeLayoutApprovalDialogHost";
import { DevReplayHost } from "../components/DevReplayHost";
import { FirstRunGate } from "../components/onboarding/FirstRunGate";
import { ReopenClosedViewShortcut } from "../components/ReopenClosedViewShortcut";
import { ThemeEditorHost } from "../components/settings/ThemeEditorHost";
import { useCopyToClipboard } from "../hooks/useCopyToClipboard";
import { Button } from "../components/ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../components/ui/collapsible";
import {
  StandalonePage,
  StandalonePageActions,
  StandalonePageHeader,
} from "../components/ui/standalone-page";
import { SharedTooltipProvider } from "../components/ui/shared-tooltip";
import { AnchoredToastProvider, ToastProvider } from "../components/ui/toast";
import { useClientSettings } from "../hooks/useSettings";
import {
  deriveLogicalProjectKeyFromSettings,
  derivePhysicalProjectKeyFromPath,
  selectProjectGroupingSettings,
} from "@t3tools/client-runtime/state/project-grouping";
import { useUiStateStore } from "../uiStateStore";
import { configureClientTracing } from "../observability/clientTracing";
import { resolveInitialServerAuthGateState } from "../environments/primary";
import { useAtomValue } from "@effect/atom-react";
import { primaryServerConfigAtom, primaryServerWelcomeAtom } from "../state/server";
import { readProject } from "../state/entities";

import { isChunkLoadError } from "../lib/chunkReloadGuard";

export const Route = createRootRoute({
  beforeLoad: async () => {
    const authGateState = await resolveInitialServerAuthGateState();
    if (authGateState.status === "authenticated") {
      // Idempotent, so every navigation can ask for it.
      void configureClientTracing();
    }
    return {
      authGateState,
    };
  },
  component: RootRouteView,
  errorComponent: RootRouteErrorView,
  notFoundComponent: RootRouteNotFoundView,
  head: () => ({
    meta: [{ name: "title", content: APP_DISPLAY_NAME }],
  }),
});

function RootRouteNotFoundView() {
  const gt = useGT();
  return (
    <main className="flex min-h-0 min-w-0 flex-1">
      <StandalonePage>
        <StandalonePageHeader
          title={gt`Page not found`}
          description={gt`This link does not lead anywhere in ${{ app: APP_BASE_NAME }}.`}
        />
        <StandalonePageActions>
          <Button render={<Link to="/" replace />}>
            <T>Go home</T>
          </Button>
        </StandalonePageActions>
      </StandalonePage>
    </main>
  );
}

function RootRouteView() {
  // Above every branch: app services raise toasts for the whole page, so the surface they write to
  // must not unmount when the root switches branches (for example /welcome to the app shell).
  return (
    <ToastProvider>
      <AnchoredToastProvider>
        {/* One tooltip for every trigger in the app: mounting a tooltip per trigger made opening a
            thread, panel or message pay for tooltips nobody hovers. */}
        <SharedTooltipProvider>
          <RootRouteBranch />
        </SharedTooltipProvider>
      </AnchoredToastProvider>
    </ToastProvider>
  );
}

function RootRouteBranch() {
  const pathname = useLocation({ select: (location) => location.pathname });
  const { authGateState } = Route.useRouteContext();
  // Once true, stays true: a visit to /welcome means the bootstrap already chose a route.
  const [returningFromWelcome, setReturningFromWelcome] = useState(pathname === "/welcome");
  if (pathname === "/welcome" && !returningFromWelcome) setReturningFromWelcome(true);

  if (pathname === "/pair" || pathname === "/connect-agent") {
    return <Outlet />;
  }

  const isWelcome = pathname === "/welcome";
  if (authGateState.status !== "authenticated") {
    return <Outlet />;
  }

  // Settings can reopen /welcome mid-session, so it mounts everything the app does except the
  // first-run gate and the event router, whose first navigation would leave the page.
  const appHosts = (
    <>
      {/* Pairing links confirm through ConfirmDialogHost, so this mounts alongside it. */}
      <ReopenClosedViewShortcut />
      <ConfirmDialogHost />
      <WorktreeLayoutApprovalDialogHost />
      <CustomSnoozeDialogHost />
      <ThreadGroupDialogHost />
      <TasksDialogHost />
      <ThreadWorkspaceDialogHost />
      <WorkstationDialogHost />
      {import.meta.env.DEV ? <DevReplayHost /> : null}
    </>
  );
  const appShell = (
    <CommandPalette>
      {/* Setup starts with an empty workspace, so the Welcome page has no thread list. */}
      <AppSidebarLayout showSidebar={!isWelcome}>
        <Outlet />
      </AppSidebarLayout>
    </CommandPalette>
  );

  return (
    <>
      {isWelcome ? (
        <>
          {appHosts}
          {appShell}
        </>
      ) : (
        <FirstRunGate>
          {appHosts}
          <EventRouter skipInitialBootstrapNavigation={returningFromWelcome} />
          {appShell}
        </FirstRunGate>
      )}
      {/* Above both shells and the router, so drafts survive navigation, including to /welcome. */}
      <ThemeEditorHost />
    </>
  );
}

function RootRouteErrorView({ error }: ErrorComponentProps) {
  const router = useRouter();
  const gt = useGT();
  const pathname = useLocation({ select: (location) => location.pathname });
  const report = errorReport(error, pathname);
  const { copyToClipboard, isCopied } = useCopyToClipboard({
    target: {
      target: "error-report",
      unavailableMessage: msg("Your browser blocked clipboard access."),
      failureMessage: msg("Failed to copy error-report to the clipboard."),
    },
  });

  return (
    <StandalonePage>
      <StandalonePageHeader
        title={gt`This page ran into an error`}
        description={gt`Your conversations are safe on the workstation, and agents there keep working.`}
      />
      <StandalonePageActions>
        <Button
          onClick={() =>
            isChunkLoadError(error) ? window.location.reload() : void router.invalidate()
          }
        >
          <T>Try again</T>
        </Button>
      </StandalonePageActions>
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
    </StandalonePage>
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

function EventRouter({
  skipInitialBootstrapNavigation,
}: {
  readonly skipInitialBootstrapNavigation: boolean;
}) {
  const navigate = useNavigate();
  const pathname = useLocation({ select: (loc) => loc.pathname });
  const projectGroupingSettings = useClientSettings(selectProjectGroupingSettings);
  const serverConfig = useAtomValue(primaryServerConfigAtom);
  const serverWelcome = useAtomValue(primaryServerWelcomeAtom);
  const readPathname = useEffectEvent(() => pathname);
  const handledBootstrapThreadIdRef = useRef<string | null>(null);
  const skipInitialBootstrapNavigationRef = useRef(skipInitialBootstrapNavigation);

  const handleWelcome = useEffectEvent((payload: ServerLifecycleWelcomePayload | null) => {
    if (!payload) return;

    void (async () => {
      if (!payload.bootstrapProjectId || !payload.bootstrapThreadId) {
        return;
      }
      const bootstrapProject = readProject(
        scopeProjectRef(payload.environment.environmentId, payload.bootstrapProjectId),
      );
      const bootstrapProjectKey =
        (bootstrapProject
          ? deriveLogicalProjectKeyFromSettings(bootstrapProject, projectGroupingSettings)
          : null) ??
        (serverConfig?.cwd
          ? derivePhysicalProjectKeyFromPath(payload.environment.environmentId, serverConfig.cwd)
          : null) ??
        scopedProjectKey(
          scopeProjectRef(payload.environment.environmentId, payload.bootstrapProjectId),
        );
      useUiStateStore.getState().setProjectExpanded(bootstrapProjectKey, true);

      if (readPathname() !== "/") {
        return;
      }
      if (skipInitialBootstrapNavigationRef.current) {
        skipInitialBootstrapNavigationRef.current = false;
        handledBootstrapThreadIdRef.current = payload.bootstrapThreadId;
        return;
      }
      if (handledBootstrapThreadIdRef.current === payload.bootstrapThreadId) {
        return;
      }
      await navigate({
        to: "/$environmentId/$threadId",
        params: {
          environmentId: payload.environment.environmentId,
          threadId: payload.bootstrapThreadId,
        },
        replace: true,
      });
      handledBootstrapThreadIdRef.current = payload.bootstrapThreadId;
    })().catch(() => undefined);
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- expands the bootstrap project in the UI store and navigates the router on a server welcome
  useEffect(() => {
    handleWelcome(serverWelcome);
  }, [serverWelcome]);

  return null;
}
