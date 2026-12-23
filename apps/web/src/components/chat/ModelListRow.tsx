import { type ProviderDriverKind, type ProviderInstanceId } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { memo } from "react";
import { CheckIcon, StarIcon } from "lucide-react";
import { getDisplayModelName } from "./providerIconUtils";
import { ComboboxItem } from "../ui/combobox";
import { Button } from "../ui/button";
import { Kbd } from "../ui/kbd";
import { cn } from "~/lib/utils";
import { modelPickerModelKey } from "./modelPickerKeys";
import { ProviderInstanceIcon } from "./ProviderInstanceIcon";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

export const ModelListRow = memo(function ModelListRow(props: {
  index: number;
  slug: string;
  name: string;
  subProvider?: string | undefined;
  instanceId: ProviderInstanceId;
  driverKind: ProviderDriverKind;
  providerDisplayName: string;
  providerAccentColor?: string | undefined;
  /** Search and Favorites mix providers; a provider's own list names it once, above. */
  showProvider: boolean;
  isFavorite: boolean;
  isSelected: boolean;
  /** Marks this instance apart from another of the same provider. */
  showInstanceBadge: boolean;
  isNew?: boolean;
  unavailable?: boolean;
  jumpLabel?: string | null;
  disabledReason?: string | null;
  onToggleFavorite: (instanceId: ProviderInstanceId, slug: string) => void;
}) {
  const gt = useGT();
  const name = getDisplayModelName({
    slug: props.slug,
    name: props.name,
    subProvider: props.subProvider,
  });

  const row = (
    <ComboboxItem
      selectedFill={false}
      index={props.index}
      value={modelPickerModelKey(props.instanceId, props.slug)}
      disabled={Boolean(props.disabledReason)}
      className={cn(
        "group relative w-full !min-w-0 max-w-full cursor-pointer",
        props.disabledReason &&
          "data-disabled:pointer-events-auto data-disabled:cursor-not-allowed",
      )}
    >
      {props.showProvider ? (
        <ProviderInstanceIcon
          driverKind={props.driverKind}
          displayName={props.providerDisplayName}
          accentColor={props.providerAccentColor}
          showBadge={props.showInstanceBadge}
          className="size-4"
          iconClassName="size-4"
        />
      ) : null}
      <div className="flex min-w-0 flex-1 items-center gap-2 text-left">
        <div
          className="min-w-0 truncate"
          // Names the row in full on hover only when it is cut off.
          onPointerEnter={(event) => {
            const label = event.currentTarget;
            label.title = label.scrollWidth > label.clientWidth ? name : "";
          }}
        >
          {name}
          <span className="sr-only">, {props.providerDisplayName}</span>
        </div>
        {props.subProvider ? (
          <span className="min-w-0 shrink truncate text-secondary-label text-xs">
            {props.subProvider}
          </span>
        ) : null}
        {props.unavailable ? (
          <span className="shrink-0 text-secondary-label text-xs">
            <T context="badge on a model that cannot be selected">Unavailable</T>
          </span>
        ) : props.isNew ? (
          <span className="shrink-0 text-secondary-label text-xs" aria-label={gt`New model`}>
            {gt({ context: "badge on a newly added model" })`New`}
          </span>
        ) : null}
      </div>

      <SharedTooltipTrigger
        render={
          <Button
            size="icon-xs"
            variant="ghost-muted"
            className="-my-1"
            onClick={(event) => {
              event.stopPropagation();
              props.onToggleFavorite(props.instanceId, props.slug);
            }}
            onKeyDown={(event) => {
              // The row would pick its model; every other key, such as Escape, is the picker's.
              if (event.key === "Enter" || event.key === " ") event.stopPropagation();
            }}
            disabled={Boolean(props.disabledReason)}
            aria-label={props.isFavorite ? gt`Remove from favorites` : gt`Add to favorites`}
          >
            <StarIcon
              className={cn(
                "size-3.5",
                props.isFavorite
                  ? "fill-current"
                  : "opacity-0 group-hover:opacity-100 group-data-highlighted:opacity-100 in-focus-visible:opacity-100 pointer-coarse:opacity-100",
              )}
            />
          </Button>
        }
        label={props.isFavorite ? gt`Remove from favorites` : gt`Add to favorites`}
        align="center"
      />
      {/* One slot, so the check and the jump keys line up down the list. */}
      <span className="flex w-7 shrink-0 justify-end pointer-coarse:w-4">
        {props.isSelected ? (
          <CheckIcon className="size-3.5 text-foreground" aria-hidden="true" />
        ) : props.jumpLabel ? (
          <Kbd className="pointer-coarse:hidden">{props.jumpLabel}</Kbd>
        ) : null}
      </span>
    </ComboboxItem>
  );

  if (!props.disabledReason) {
    return row;
  }

  return (
    <SharedTooltipTrigger
      render={row}
      label={props.disabledReason}
      side="left"
      align="center"
      disabled={false}
    />
  );
});
