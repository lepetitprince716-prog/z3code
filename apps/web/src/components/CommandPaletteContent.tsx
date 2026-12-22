import { T, useGT } from "gt-react";
import { ArrowDownIcon, ArrowLeftIcon, ArrowUpIcon } from "lucide-react";
import { type ComponentProps, type ReactNode, type RefObject } from "react";

import { Button } from "./ui/button";
import { Command, CommandFooter, CommandInput, CommandPanel } from "./ui/command";
import { Kbd, KbdGroup } from "./ui/kbd";
import { Spinner } from "./ui/spinner";

/**
 * A view replacing another inside an open dialog mounts with focus on the body,
 * left there by the removed input. Claim it so typing cannot reach the composer
 * behind the modal. On first open the dialog's own initial focus handles it.
 */
function claimFocusInOpenDialog(input: HTMLInputElement, focusInput: boolean) {
  const active = input.ownerDocument.activeElement;
  const dialog = input.closest<HTMLElement>('[role="dialog"]');
  if (active === null || active === input.ownerDocument.body || dialog?.contains(active)) {
    (input.disabled || !focusInput ? dialog : input)?.focus();
  }
}

export interface PendingInputSelection {
  readonly value: string;
  readonly start: number | null;
  readonly end: number | null;
  readonly direction: "forward" | "backward" | "none" | null;
}

function restorePendingSelection(
  input: HTMLInputElement,
  pendingSelectionRef: RefObject<PendingInputSelection | null> | undefined,
) {
  const selection = pendingSelectionRef?.current;
  if (!pendingSelectionRef || !selection) return;
  pendingSelectionRef.current = null;
  if (input.value !== selection.value) return;
  input.setSelectionRange(selection.start, selection.end, selection.direction ?? undefined);
}

type CommandPaletteContentProps = Omit<ComponentProps<typeof Command>, "children"> & {
  readonly children: ReactNode;
  /** Says what is loading; a spinner shows at the end of the field while it is set. */
  readonly busyLabel?: string | undefined;
  readonly escapeLabel?: ReactNode;
  readonly footerActionLabel?: ReactNode;
  /** Off for a list to pick from on touch, where focus would raise the on-screen keyboard. */
  readonly focusInput?: boolean;
  readonly inputAccessory?: ReactNode;
  readonly inputProps: ComponentProps<typeof CommandInput>;
  /** Shows a Back button before the field. */
  readonly onBack?: (() => void) | undefined;
  readonly pendingSelectionRef?: RefObject<PendingInputSelection | null>;
  readonly showBackHint?: boolean;
  readonly testId?: string;
};

export function CommandPaletteContent({
  busyLabel,
  children,
  escapeLabel,
  focusInput = true,
  footerActionLabel,
  inputAccessory,
  inputProps,
  onBack,
  pendingSelectionRef,
  showBackHint,
  testId,
  ...commandProps
}: CommandPaletteContentProps) {
  const gt = useGT();
  return (
    <div className="contents" data-testid={testId}>
      <Command {...commandProps}>
        <div className="flex shrink-0 items-center ps-1 pe-2 pt-2 max-sm:pe-14">
          {onBack ? (
            <Button
              variant="ghost-muted"
              size="icon-sm"
              className="ms-0.5 sm:ms-1"
              aria-label={gt`Back`}
              onClick={onBack}
            >
              <ArrowLeftIcon />
            </Button>
          ) : null}
          {/* The text keeps its place when the search icon becomes a Back button. */}
          <div className={onBack ? "-ms-3 min-w-0 flex-1 sm:-ms-2.5" : "min-w-0 flex-1"}>
            <CommandInput
              autoFocus={false}
              {...(onBack ? { startAddon: null } : {})}
              {...inputProps}
              ref={(input) => {
                if (!input) return;
                restorePendingSelection(input, pendingSelectionRef);
                claimFocusInOpenDialog(input, focusInput);
              }}
            />
          </div>
          {busyLabel ? (
            <Spinner aria-hidden size="md" tone="muted" className="mx-2 shrink-0" />
          ) : null}
          {inputAccessory}
          <span role="status" className="sr-only">
            {busyLabel}
          </span>
        </div>
        <CommandPanel>{children}</CommandPanel>
        <CommandFooter className="pointer-coarse:hidden">
          <KbdGroup>
            <Kbd>
              <ArrowUpIcon />
            </Kbd>
            <Kbd>
              <ArrowDownIcon />
            </Kbd>
            <span>
              <T>Navigate</T>
            </span>
          </KbdGroup>
          {footerActionLabel !== undefined ? (
            <KbdGroup>
              <Kbd>Enter</Kbd>
              <span>{footerActionLabel}</span>
            </KbdGroup>
          ) : null}
          {showBackHint ? (
            <KbdGroup>
              <Kbd>Backspace</Kbd>
              <span>
                <T>Back</T>
              </span>
            </KbdGroup>
          ) : null}
          <KbdGroup>
            <Kbd>Esc</Kbd>
            <span>{escapeLabel ?? <T>Close</T>}</span>
          </KbdGroup>
        </CommandFooter>
      </Command>
    </div>
  );
}
