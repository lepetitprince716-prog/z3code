import { Dialog as CommandDialogPrimitive } from "@base-ui/react/dialog";
import { useGT } from "gt-react";
import { SearchIcon, XIcon } from "lucide-react";
import { useEffect, useLayoutEffect, useRef } from "react";
import type * as React from "react";
import { cn } from "~/lib/utils";
import { useNativeTitlebarHeight } from "~/lib/windowControlsOverlay";
import {
  Autocomplete,
  AutocompleteCollection,
  AutocompleteGroup,
  AutocompleteGroupLabel,
  AutocompleteInput,
  AutocompleteItem,
  AutocompleteList,
  AutocompleteListHeading,
  AutocompleteListVirtualized,
} from "~/components/ui/autocomplete";
import {
  DIALOG_BACKDROP_CLASS,
  DIALOG_MOBILE_SHEET_CLASS,
  DIALOG_POPUP_CLASS,
} from "~/components/ui/dialog-styles";
import { Button } from "~/components/ui/button";
import {
  CloseOnBack,
  closeOpenPopups,
  PopupActionsProvider,
  usePopupActionsRef,
} from "~/components/ui/open-popups";

function CommandDialog<Payload>(props: CommandDialogPrimitive.Root.Props<Payload>) {
  const actionsRef = usePopupActionsRef(props.actionsRef);
  return (
    <PopupActionsProvider value={actionsRef}>
      <CommandDialogPrimitive.Root {...props} actionsRef={actionsRef} />
    </PopupActionsProvider>
  );
}

function CommandDialogPortal(props: CommandDialogPrimitive.Portal.Props) {
  return <CommandDialogPrimitive.Portal {...props} />;
}

function CommandDialogBackdrop({ className, ...props }: CommandDialogPrimitive.Backdrop.Props) {
  return (
    <CommandDialogPrimitive.Backdrop
      forceRender
      className={cn(DIALOG_BACKDROP_CLASS, "data-ending-style:pointer-events-none", className)}
      data-slot="command-dialog-backdrop"
      {...props}
    />
  );
}

function CommandDialogViewport({ className, ...props }: CommandDialogPrimitive.Viewport.Props) {
  // Short desktop windows would put the search field under the native window controls.
  const nativeTitlebarHeight = useNativeTitlebarHeight();
  const titlebarStyle = {
    "--command-titlebar-height": `${nativeTitlebarHeight}px`,
  } as React.CSSProperties;
  return (
    <CommandDialogPrimitive.Viewport
      className={cn(
        "pointer-events-none fixed inset-0 z-50 flex flex-col items-center pt-[max(env(safe-area-inset-top),--spacing(3))] [-webkit-app-region:no-drag] sm:px-4 sm:pt-[max(min(14vh,calc(94vh-32rem)),--spacing(4),calc(var(--command-titlebar-height)+--spacing(2)))] sm:pb-4",
        className,
      )}
      data-slot="command-dialog-viewport"
      style={titlebarStyle}
      {...props}
    />
  );
}

const POPUP =
  '[data-open]:is([data-slot="menu-popup"],[data-slot="select-popup"],[data-slot="popover-popup"],[data-slot="combobox-popup"])';
const canFocus = (el: HTMLElement | null): el is HTMLElement =>
  !!(el && el !== document.body && !el.closest(":disabled,[inert]")) &&
  el.checkVisibility({ visibilityProperty: true });
// Rendered inside the portal, so it mounts each time the palette opens.
function CloseOpenPopups({ triggerRef }: { triggerRef: React.RefObject<HTMLElement | null> }) {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- capture the open popup trigger before focus moves or popups close
  useLayoutEffect(() => {
    const byId = (el: Element) => document.getElementById(el.getAttribute("aria-controls") ?? "");
    const open = [...document.querySelectorAll<HTMLElement>("[data-popup-open][aria-controls]")];
    triggerRef.current = open.find((el) => !el.closest(POPUP) && byId(el)?.closest(POPUP)) ?? null;
  }, [triggerRef]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- popups opened before the palette would stay drawn above it
  useEffect(closeOpenPopups, []);
  return null;
}

function CommandDialogPopup({
  className,
  children,
  finalFocus,
  inputFocus = true,
  onBackdropPointerDown,
  ...props
}: CommandDialogPrimitive.Popup.Props & {
  /** Off opens with focus on the dialog, so a list to pick from keeps the on-screen keyboard down. */
  inputFocus?: boolean;
  onBackdropPointerDown?: React.PointerEventHandler<HTMLDivElement>;
}) {
  const gt = useGT();
  const popupRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  // A popup open under the palette had focus, and that element is hidden once the popup closes,
  // so fall back to the popup's trigger.
  const resolveFinalFocus: CommandDialogPrimitive.Popup.Props["finalFocus"] = (closeType) => {
    const next = typeof finalFocus === "function" ? finalFocus(closeType) : (finalFocus ?? true);
    if (next === false || next === undefined) return false;
    // A function makes the return explicit, which drops Base UI's check that focus has not
    // already moved elsewhere; keep that check for the default.
    const active = document.activeElement;
    if (
      next === true &&
      typeof finalFocus !== "function" &&
      active &&
      active !== document.body &&
      !popupRef.current?.contains(active)
    )
      return false;
    const target = next === true || next === null ? null : "current" in next ? next.current : next;
    if (canFocus(target)) return target;
    const trigger = triggerRef.current;
    return canFocus(trigger) ? trigger : (target ?? true);
  };
  return (
    <CommandDialogPortal>
      <CloseOpenPopups triggerRef={triggerRef} />
      <CloseOnBack />
      <CommandDialogBackdrop onPointerDown={onBackdropPointerDown} />
      <CommandDialogViewport>
        <CommandDialogPrimitive.Popup
          // The first tabbable can be an input addon, such as a submenu's Back button.
          // Skip disabled inputs and Autocomplete's hidden sync input so Base UI focuses the popup.
          initialFocus={() =>
            (inputFocus
              ? popupRef.current?.querySelector<HTMLInputElement>(
                  'input:not(:disabled):not([aria-hidden="true"])',
                )
              : popupRef.current) ?? true
          }
          finalFocus={resolveFinalFocus}
          ref={popupRef}
          className={cn(
            DIALOG_POPUP_CLASS,
            DIALOG_MOBILE_SHEET_CLASS,
            "pointer-events-auto max-w-160 text-foreground data-ending-style:pointer-events-none max-sm:flex-1 sm:max-h-128",
            className,
          )}
          data-slot="command-dialog-popup"
          {...props}
        >
          {children}
          {/* A phone has no Escape key, and the sheet leaves little of the page to tap. */}
          <CommandDialogPrimitive.Close
            data-slot="command-dialog-close"
            render={
              <Button
                variant="ghost-muted"
                size="icon"
                className="absolute end-2 top-2 sm:hidden"
                aria-label={gt`Close`}
              />
            }
          >
            <XIcon />
          </CommandDialogPrimitive.Close>
        </CommandDialogPrimitive.Popup>
      </CommandDialogViewport>
    </CommandDialogPortal>
  );
}

function Command({
  autoHighlight = "always",
  keepHighlight = true,
  ...props
}: React.ComponentProps<typeof Autocomplete>) {
  return (
    <Autocomplete
      autoHighlight={autoHighlight}
      inline
      keepHighlight={keepHighlight}
      open
      {...props}
    />
  );
}

function CommandInput({
  className,
  placeholder,
  startAddon,
  ...props
}: React.ComponentProps<typeof AutocompleteInput>) {
  const addon = startAddon === undefined ? <SearchIcon /> : startAddon;
  return (
    <AutocompleteInput
      autoFocus
      className={cn(
        "*:data-[slot=autocomplete-input]:text-ellipsis border-transparent bg-transparent has-focus-visible:border-transparent has-focus-visible:ring-0",
        // The text starts where the rows' titles start.
        addon && "sm:*:data-[slot=autocomplete-input]:ps-[calc(--spacing(8.5)-1px)]",
        className,
      )}
      placeholder={placeholder}
      startAddon={addon}
      {...props}
    />
  );
}

function CommandList({ className, ...props }: React.ComponentProps<typeof AutocompleteList>) {
  return (
    <AutocompleteList
      className={cn("not-empty:scroll-py-1.5 not-empty:p-1.5", className)}
      data-slot="command-list"
      {...props}
    />
  );
}

function CommandListVirtualized({
  className,
  ...props
}: React.ComponentProps<typeof AutocompleteListVirtualized>) {
  return (
    <AutocompleteListVirtualized
      className={cn("flex min-h-0 flex-col", className)}
      data-slot="command-list"
      {...props}
    />
  );
}

function CommandListHeading({
  className,
  ...props
}: React.ComponentProps<typeof AutocompleteListHeading>) {
  return (
    <AutocompleteListHeading className={className} data-slot="command-group-label" {...props} />
  );
}

function CommandPanel({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-[inherit] **:data-[slot=scroll-area-scrollbar]:mt-2 [touch-action:pan-y]",
        className,
      )}
      {...props}
    />
  );
}

function CommandGroup({ className, ...props }: React.ComponentProps<typeof AutocompleteGroup>) {
  return <AutocompleteGroup className={className} data-slot="command-group" {...props} />;
}

function CommandGroupLabel({
  className,
  ...props
}: React.ComponentProps<typeof AutocompleteGroupLabel>) {
  return (
    <AutocompleteGroupLabel className={className} data-slot="command-group-label" {...props} />
  );
}

function CommandCollection({ ...props }: React.ComponentProps<typeof AutocompleteCollection>) {
  return <AutocompleteCollection data-slot="command-collection" {...props} />;
}

function CommandItem({
  className,
  active,
  ...props
}: React.ComponentProps<typeof AutocompleteItem> & { active?: boolean }) {
  return (
    <AutocompleteItem
      className={cn(
        "min-h-9 pointer-coarse:min-h-11 phone:min-h-11",
        // The palette tracks its own row, so the primitive's highlight stays out of it.
        active === undefined
          ? "data-selected:not-data-highlighted:bg-accent"
          : "data-highlighted:bg-transparent data-highlighted:text-inherit",
        active && "bg-accent! text-accent-foreground!",
        className,
      )}
      data-active={active || undefined}
      data-slot="command-item"
      {...props}
    />
  );
}

function CommandShortcut({ className, ...props }: React.ComponentProps<"kbd">) {
  return (
    <kbd
      className={cn(
        "shrink-0 font-medium font-sans text-secondary-label text-xs pointer-coarse:hidden",
        className,
      )}
      data-slot="command-shortcut"
      {...props}
    />
  );
}

function CommandFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "relative flex items-center gap-4 px-4 pt-1 pb-3 text-secondary-label text-xs",
        className,
      )}
      data-slot="command-footer"
      {...props}
    />
  );
}

export {
  Command,
  CommandCollection,
  CommandDialog,
  CommandDialogPopup,
  CommandFooter,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandList,
  CommandListHeading,
  CommandListVirtualized,
  CommandPanel,
  CommandShortcut,
};
