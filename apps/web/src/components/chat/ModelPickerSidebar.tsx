import { Toolbar } from "@base-ui/react/toolbar";
import { type ProviderInstanceId } from "@t3tools/contracts";
import { memo, type ComponentProps, type ReactElement } from "react";
import { useGT } from "gt-react";
import { PlusIcon, StarIcon } from "lucide-react";
import { ProviderInstanceIcon } from "./ProviderInstanceIcon";
import { useProviderUnavailableText } from "./ProviderUnavailableNotice";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { cn } from "~/lib/utils";
import {
  isProviderInstancePickerReady,
  shouldShowInstanceBadge,
  type ProviderInstanceEntry,
} from "../../providerInstances";

function RailButton({
  label,
  className,
  children,
  ...props
}: { label: string } & Omit<ComponentProps<typeof Toolbar.Button>, "className"> & {
    className?: string;
  }) {
  const button = (
    <Toolbar.Button
      {...props}
      type="button"
      aria-label={label}
      className={cn(
        "flex size-9 pointer-coarse:size-10 cursor-pointer items-center justify-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-disabled:cursor-not-allowed data-disabled:opacity-40 data-disabled:hover:bg-transparent data-disabled:hover:text-muted-foreground aria-pressed:bg-accent aria-pressed:text-foreground max-sm:size-11",
        className,
      )}
    >
      {children}
    </Toolbar.Button>
  );
  return (
    <RailTooltip label={label}>
      {/* A disabled button gets no pointer events, so its wrapper opens the tooltip. */}
      {props.disabled ? <span className="flex">{button}</span> : button}
    </RailTooltip>
  );
}

function RailTooltip(props: { label: string; children: ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger render={props.children} />
      <TooltipPopup side="left" sideOffset={8} align="center">
        {props.label}
      </TooltipPopup>
    </Tooltip>
  );
}

export const ModelPickerSidebar = memo(function ModelPickerSidebar(props: {
  /** Null while a search covers every provider. */
  selectedInstanceId: ProviderInstanceId | "favorites" | null;
  onSelectInstance: (instanceId: ProviderInstanceId | "favorites") => void;
  onFocusSearch: () => void;
  instanceEntries: ReadonlyArray<ProviderInstanceEntry>;
  /** Providers this thread cannot switch to. */
  lockedInstanceIds: ReadonlySet<ProviderInstanceId> | undefined;
  /** Not ready, but the list has a model or a next step to show for them. */
  selectableUnavailableInstanceIds: ReadonlySet<ProviderInstanceId> | undefined;
  onAddProvider: (() => void) | undefined;
}) {
  const gt = useGT();
  const describeUnavailable = useProviderUnavailableText();
  return (
    <Toolbar.Root
      className="flex shrink-0 flex-col gap-1 p-1.5 pe-0"
      data-model-picker-sidebar="true"
      aria-label={gt`Providers`}
      orientation="vertical"
      onKeyDown={(event) => {
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        if (event.key === "ArrowRight") {
          event.preventDefault();
          props.onFocusSearch();
        }
      }}
    >
      <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto overscroll-contain [scrollbar-width:none]">
        <RailButton
          label={gt`Favorites`}
          aria-pressed={props.selectedInstanceId === "favorites"}
          onClick={() => props.onSelectInstance("favorites")}
        >
          <StarIcon className="size-4" aria-hidden />
        </RailButton>
        {props.instanceEntries.map((entry) => {
          const ready = isProviderInstancePickerReady(entry);
          const locked = props.lockedInstanceIds?.has(entry.instanceId) ?? false;
          const label = locked
            ? gt`${{ provider: entry.displayName }} is unavailable in this thread. Start a new thread to switch providers.`
            : ready
              ? entry.displayName
              : describeUnavailable(entry.snapshot);
          return (
            <RailButton
              key={entry.instanceId}
              label={label}
              data-model-picker-provider={entry.instanceId}
              data-provider-accent-color={entry.accentColor}
              aria-pressed={props.selectedInstanceId === entry.instanceId}
              disabled={
                locked || (!ready && !props.selectableUnavailableInstanceIds?.has(entry.instanceId))
              }
              onClick={() => props.onSelectInstance(entry.instanceId)}
            >
              <ProviderInstanceIcon
                driverKind={entry.driverKind}
                displayName={entry.displayName}
                accentColor={entry.accentColor}
                showBadge={shouldShowInstanceBadge(entry, props.instanceEntries)}
                iconClassName="size-4.5"
                className={cn(!ready && "opacity-40")}
              />
            </RailButton>
          );
        })}
      </div>
      {props.onAddProvider ? (
        <RailButton label={gt`Add provider`} onClick={props.onAddProvider}>
          <PlusIcon className="size-4" aria-hidden />
        </RailButton>
      ) : null}
    </Toolbar.Root>
  );
});
