import { useLegendListRef } from "~/hooks/useLegendListRef";
import { LegendList, type LegendListRef } from "@legendapp/list/react";
import { useGT } from "gt-react";
import { CheckIcon } from "lucide-react";
import { useRef, useState, useSyncExternalStore } from "react";
import {
  type AppearanceFont,
  cssFontFamilies,
  isFontFamilyAvailable,
  isMonospaceFamily,
  queryInstalledFontFamilies,
} from "../../appearanceFonts";
import { Button } from "../ui/button";
import {
  Combobox,
  ComboboxEmpty,
  ComboboxSearchInput,
  ComboboxItem,
  ComboboxListVirtualized,
  ComboboxPopup,
  ComboboxTrigger,
} from "../ui/combobox";
import { SelectButton } from "../ui/select";
import { stackedThreadToast, toastManager } from "../ui/toast";

const DEFAULT_FONT_VALUE = "__default__";
export const SYSTEM_SANS_FAMILY = "system-ui";
export const SYSTEM_MONOSPACE_FAMILY = "monospace";

function supportsFontEnumeration(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof (window as { queryLocalFonts?: unknown }).queryLocalFonts === "function"
  );
}

type FontEnumerationState =
  | { readonly status: "unknown" }
  | { readonly status: "granted"; readonly families: readonly string[] }
  | { readonly status: "unavailable" };

let enumerationState: FontEnumerationState = supportsFontEnumeration()
  ? { status: "unknown" }
  : { status: "unavailable" };
const enumerationListeners = new Set<() => void>();

function subscribeToEnumeration(listener: () => void): () => void {
  probeAlreadyGrantedPermission();
  enumerationListeners.add(listener);
  return () => enumerationListeners.delete(listener);
}

function readEnumerationState(): FontEnumerationState {
  return enumerationState;
}

let enumerationLoad: Promise<void> | null = null;

/** Query installed fonts; call from a user gesture (the permission prompt needs one). */
function discoverInstalledFonts(): void {
  if (enumerationState.status !== "unknown" || enumerationLoad !== null) return;
  enumerationLoad = queryInstalledFontFamilies().then((result) => {
    enumerationState =
      result.status === "granted"
        ? { status: "granted", families: result.families }
        : { status: "unavailable" };
    enumerationLoad = null;
    for (const listener of enumerationListeners) listener();
  });
}

let grantedProbeStarted = false;

/** Browsers with permission need no user gesture to enumerate fonts. */
function probeAlreadyGrantedPermission(): void {
  if (grantedProbeStarted || enumerationState.status !== "unknown") return;
  grantedProbeStarted = true;
  const permissions = typeof navigator !== "undefined" ? navigator.permissions : undefined;
  if (typeof permissions?.query !== "function") return;
  permissions.query({ name: "local-fonts" as PermissionName }).then(
    (status) => {
      if (status.state === "granted") discoverInstalledFonts();
    },
    () => {},
  );
}

function useFontEnumeration(): FontEnumerationState {
  return useSyncExternalStore(subscribeToEnumeration, readEnumerationState);
}

export function useFontName(): (family: string) => string {
  const gt = useGT();
  return (family) => {
    if (family === SYSTEM_SANS_FAMILY) return gt`System font`;
    if (family === SYSTEM_MONOSPACE_FAMILY) return gt`System monospace`;
    return family;
  };
}

export function FontFamilyPicker({
  ariaLabel,
  defaultFont,
  selectedFamily,
  requireMonospace = false,
  onSelect,
}: {
  ariaLabel: string;
  defaultFont: AppearanceFont;
  selectedFamily: string;
  requireMonospace?: boolean;
  onSelect: (family: string) => void;
}) {
  const gt = useGT();
  const fontName = useFontName();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const listRef = useRef<LegendListRef | null>(null);
  const [listHeight, setListHeight] = useState(288);
  const handleMetricsChange = () => {
    const metrics = listRef.current?.getState();
    if (metrics) setListHeight(Math.min(metrics.contentLength, 288));
  };
  const scrollRef = useLegendListRef(listRef, handleMetricsChange);
  const enumeration = useFontEnumeration();

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (nextOpen) setQuery("");
  };

  const systemFamily = requireMonospace ? SYSTEM_MONOSPACE_FAMILY : SYSTEM_SANS_FAMILY;
  const typed = query.trim();
  const items = (() => {
    const families = [
      systemFamily,
      ...(enumeration.status === "granted" ? enumeration.families : []),
    ];
    if (typed.length === 0) return [DEFAULT_FONT_VALUE, ...families];
    const needle = typed.toLowerCase();
    const matches = families.filter((family) => fontName(family).toLowerCase().includes(needle));
    return matches.some((family) => family.toLowerCase() === needle) ||
      !isFontFamilyAvailable(typed)
      ? matches
      : [typed, ...matches];
  })();

  const selectedValue = selectedFamily.length === 0 ? DEFAULT_FONT_VALUE : selectedFamily;

  const handlePick = (value: string) => {
    setOpen(false);
    if (value !== DEFAULT_FONT_VALUE && requireMonospace && !isMonospaceFamily(value)) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`"${{ font: value }}" isn't monospace`,
          description: gt`Code and terminal need a fixed-width font, so the current font was kept.`,
        }),
      );
      return;
    }
    onSelect(value === DEFAULT_FONT_VALUE ? "" : value);
  };

  const renderItem = (item: string, index: number) => {
    const isDefault = item === DEFAULT_FONT_VALUE;
    return (
      <ComboboxItem index={index} key={item} value={item}>
        <div className="flex w-full min-w-0 items-center justify-between gap-2">
          <span
            className="min-w-0 truncate"
            style={{ fontFamily: isDefault ? defaultFont.stack : (cssFontFamilies(item) ?? "") }}
          >
            {isDefault ? defaultFont.name : fontName(item)}
          </span>
          <span className="flex shrink-0 items-center gap-1.5">
            {isDefault ? (
              <span className="text-xs text-muted-foreground">
                {gt({ context: "marks the default font" })`default`}
              </span>
            ) : null}
            {item === selectedValue ? (
              <CheckIcon className="size-3.5 text-muted-foreground" />
            ) : null}
          </span>
        </div>
      </ComboboxItem>
    );
  };

  const extraData = { items, selectedValue, defaultFont };

  return (
    <Combobox
      items={items}
      filteredItems={items}
      autoHighlight
      virtualized
      open={open}
      onOpenChange={handleOpenChange}
      value={selectedValue}
      onValueChange={(next) => {
        if (typeof next === "string") handlePick(next);
      }}
      onItemHighlighted={(_value, eventDetails) => {
        if (!open || eventDetails.index < 0 || eventDetails.reason !== "keyboard") return;
        void listRef.current?.scrollIndexIntoView?.({ index: eventDetails.index, animated: false });
      }}
    >
      <ComboboxTrigger aria-label={ariaLabel} render={<SelectButton size="sm" />}>
        {selectedFamily.length === 0 ? defaultFont.name : fontName(selectedFamily)}
      </ComboboxTrigger>
      <ComboboxPopup align="end" className="flex w-72 flex-col">
        <ComboboxSearchInput
          maxLength={200}
          placeholder={enumeration.status === "granted" ? gt`Search fonts…` : gt`Type a font name…`}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            // Enter would close the popup as if the unknown name had been taken.
            if (event.key === "Enter" && items.length === 0) event.preventBaseUIHandler();
          }}
        />
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <ComboboxEmpty>{gt`This device has no font with that name.`}</ComboboxEmpty>
          {/* Short windows cap the popup; every level down to the list must shrink or rows are clipped unreachably. */}
          <div className="relative flex min-h-0 max-h-72 w-full flex-1 flex-col overflow-hidden">
            <ComboboxListVirtualized className="flex min-h-0 flex-col">
              <LegendList<string>
                ref={scrollRef}
                data={items}
                dataKey={query}
                initialScrollOffset={0}
                // Base UI selects virtualized rows by index; rerender surviving items when filtering changes
                // their indices.
                extraData={extraData}
                keyExtractor={(item) => item}
                renderItem={({ item, index }) => renderItem(item, index)}
                estimatedItemSize={30}
                drawDistance={360}
                onScroll={handleMetricsChange}
                onLayout={handleMetricsChange}
                onReady={handleMetricsChange}
                className="min-h-0"
                style={{ height: listHeight }}
              />
            </ComboboxListVirtualized>
          </div>
        </div>
        {enumeration.status === "unknown" ? (
          <Button
            className="m-1 mt-0"
            size="sm"
            variant="ghost-muted"
            onClick={discoverInstalledFonts}
          >
            {gt`Show installed fonts`}
          </Button>
        ) : null}
      </ComboboxPopup>
    </Combobox>
  );
}
