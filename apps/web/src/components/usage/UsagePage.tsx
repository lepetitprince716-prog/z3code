import type { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts";
import { makeWindow } from "@t3tools/shared/usageFormat";
import { T, useGT, useMessages } from "gt-react";
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react";

import { isCommandPaletteOpen } from "../../commandPaletteBus";
import { shortcutLabelForCommand } from "../../keybindings";
import { isModelPickerOpen } from "../../modelPickerVisibility";
import { useTurnMeters } from "../../state/meters";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { useUsage } from "../../state/usage";
import { AppRouteModal, AppRouteModalClose } from "../AppRouteModal";
import { ScrollArea } from "../ui/scroll-area";
import { Skeleton } from "../ui/skeleton";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { UsageLimits } from "./UsageLimits";
import { UsageHeading, UsageOverview } from "./UsageOverview";
import { UsagePriceOverrides } from "./UsagePriceOverrides";
import { UsageUnreadable } from "./UsageUnreadable";
import { UsageWorkstations } from "./UsageWorkstations";
import { readUsagePagePreferences, saveUsagePagePreferences } from "./usagePagePreferences";
import { isUsageProviderKind } from "./usageProviders";
import { METRIC_OPTIONS, WINDOW_OPTIONS, resolveUsageShortcut } from "./usageShortcuts";

type WindowDays = (typeof WINDOW_OPTIONS)[number]["days"];

const windowOf = (days: WindowDays) => makeWindow(days, undefined, days === 1 ? "hour" : "day");
const COLUMN_CLASS = "mx-auto w-full max-w-5xl px-5 sm:px-6";

export function UsagePage() {
  const gt = useGT();
  const m = useMessages();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const [preferences, setPreferences] = useState(readUsagePagePreferences);
  const [window, setWindow] = useState(() => windowOf(preferences.windowDays));
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<EnvironmentId> | null>(null);
  const [priceDialog, setPriceDialog] = useState<{ readonly model?: string } | null>(null);
  const modalActionsRef = useRef<DialogPrimitive.Root.Actions | null>(null);
  const limitsRef = useRef<HTMLDivElement | null>(null);

  const hiddenProviders = new Set(preferences.hiddenProviders);
  const usage = useUsage(
    window,
    selectedIds,
    new Set([...hiddenProviders].filter(isUsageProviderKind)),
  );
  const { environments, selectedEnvironments } = usage;
  const readableIds = selectedEnvironments
    .filter((environment) => environment.isConnected && environment.canReadDiagnostics)
    .map((environment) => environment.environmentId);
  // When the connection is gone, the figures it brought stay.
  const [lastReadableIds, setLastReadableIds] = useState(readableIds);
  if (readableIds.length > 0 && readableIds.join() !== lastReadableIds.join()) {
    setLastReadableIds(readableIds);
  }
  const isAway =
    readableIds.length === 0 &&
    selectedEnvironments.some((environment) => !environment.isConnected);
  const askedIds = isAway
    ? lastReadableIds.filter((id) => selectedEnvironments.some((env) => env.environmentId === id))
    : readableIds;
  const turns = useTurnMeters(window, askedIds);

  const updatePreferences = (patch: Partial<typeof preferences>) => {
    const next = { ...preferences, ...patch };
    setPreferences(next);
    saveUsagePagePreferences(next);
  };
  const selectWindow = (days: WindowDays) => {
    updatePreferences({ windowDays: days });
    setWindow(windowOf(days));
  };
  const shortcutHint = (command: Parameters<typeof shortcutLabelForCommand>[1]) =>
    shortcutLabelForCommand(keybindings, command, { context: { usagePageOpen: true } }) ??
    undefined;

  const onUsageKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (
      event.defaultPrevented ||
      event.repeat ||
      event.isComposing ||
      isCommandPaletteOpen() ||
      isModelPickerOpen()
    )
      return;

    const command = resolveUsageShortcut(event, keybindings);
    const metric = METRIC_OPTIONS.find((option) => option.command === command)?.value;
    const days = WINDOW_OPTIONS.find((option) => option.command === command)?.days;
    if (command !== "usage.open" && metric === undefined && days === undefined) return;

    event.preventDefault();
    event.stopPropagation();
    if (command === "usage.open") modalActionsRef.current?.close();
    else if (metric === "limits") limitsRef.current?.scrollIntoView({ block: "end" });
    else if (metric !== undefined) updatePreferences({ metric });
    else if (days !== undefined) selectWindow(days);
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window capture keydown listener for usage metric, period, and close shortcuts
  useEffect(() => {
    globalThis.window.addEventListener("keydown", onUsageKeyDown, true);
    return () => globalThis.window.removeEventListener("keydown", onUsageKeyDown, true);
  }, []);

  const period = (
    <ToggleGroup
      aria-label={gt`Usage period`}
      variant="segmented"
      value={[String(preferences.windowDays)]}
      onValueChange={(next) => {
        const option = WINDOW_OPTIONS.find(({ days }) => String(days) === next[0]);
        if (option) selectWindow(option.days);
      }}
    >
      {WINDOW_OPTIONS.map((option) => (
        <Toggle key={option.days} value={String(option.days)} title={shortcutHint(option.command)}>
          {m(option.label)}
        </Toggle>
      ))}
    </ToggleGroup>
  );

  return (
    <AppRouteModal label={gt`Usage`} actionsRef={modalActionsRef}>
      <header className="relative shrink-0">
        <div className={COLUMN_CLASS}>
          <div className="flex h-14 min-w-0 items-center gap-3 pe-10">
            <h1 className="text-xl font-semibold text-foreground">
              <T>Usage</T>
            </h1>
            <UsageWorkstations
              environments={environments}
              selectedEnvironmentIds={selectedIds}
              onSelectionChange={setSelectedIds}
            />
          </div>
        </div>
        <div className="absolute end-2 top-0 flex h-14 items-center md:end-3">
          <AppRouteModalClose />
        </div>
      </header>

      <ScrollArea className="min-h-0 flex-1" observeContent>
        <div className={COLUMN_CLASS}>
          <div data-workspace-focus-place className="flex flex-col gap-8 pt-2 pb-12">
            <div ref={limitsRef} className="empty:hidden">
              <UsageLimits selectedEnvironmentIds={selectedIds} />
            </div>
            {selectedEnvironments.length === 0 ? (
              <p className="py-12 text-center text-sm text-muted-foreground">
                {environments.length === 0
                  ? gt`Add a workstation to see its use.`
                  : gt`Choose a workstation to see its use.`}
              </p>
            ) : askedIds.length === 0 ? (
              <UsageUnreadable
                environments={selectedEnvironments}
                skeleton={<UsageSkeleton period={period} />}
              />
            ) : turns === null ? (
              <UsageSkeleton period={period} />
            ) : (
              <UsageOverview
                turns={turns}
                usage={usage}
                isAway={isAway}
                window={window}
                environmentIds={askedIds}
                metric={preferences.metric}
                hiddenProviders={hiddenProviders}
                shortcutHint={shortcutHint}
                period={period}
                onSelectMetric={(next) => updatePreferences({ metric: next })}
                onHideProviders={(hidden) => updatePreferences({ hiddenProviders: [...hidden] })}
                onShowLongest={() => selectWindow(90)}
                onSetPrices={(model) => setPriceDialog(model === undefined ? {} : { model })}
              />
            )}
          </div>
        </div>
      </ScrollArea>
      {priceDialog ? (
        <UsagePriceOverrides
          usage={environments}
          initialSelectedEnvironmentIds={selectedIds}
          initialModel={priceDialog.model}
          onOpenChange={(open) => {
            if (!open) setPriceDialog(null);
          }}
        />
      ) : null}
    </AppRouteModal>
  );
}

function UsageSkeleton({ period }: { readonly period: ReactNode }) {
  return (
    <section aria-busy className="flex flex-col gap-4">
      <UsageHeading period={period}>
        <div className="flex h-15 items-center gap-8">
          <Skeleton className="h-9 w-24" />
          <Skeleton className="h-9 w-24" />
        </div>
      </UsageHeading>
      <Skeleton shape="card" className="mt-10 h-54" />
    </section>
  );
}
