import { useRouter } from "@tanstack/react-router";
import { ChevronRightIcon } from "lucide-react";
import { type ComponentPropsWithoutRef, type ReactNode, useEffect, useRef } from "react";

import { cn } from "../../lib/utils";
import { requestWorkspaceFocus } from "../../lib/workspaceFocus";

let openedRow: { readonly key: string; readonly historyIndex: number } | null = null;

/** Puts focus back on the control that led to a page of its own, once Back returns from it. */
export function useFocusOnReturn<Control extends HTMLElement>(detailKey: string | undefined) {
  const router = useRouter({ warn: false });
  const button = useRef<Control>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Focus can only move once the control that Back brings back is in the page.
  useEffect(() => {
    if (
      openedRow === null ||
      openedRow.key !== detailKey ||
      openedRow.historyIndex !== router?.state.location.state.__TSR_index
    )
      return;
    openedRow = null;
    button.current?.focus();
  }, [detailKey, router]);
  const remember = () => {
    if (detailKey !== undefined && router)
      openedRow = { key: detailKey, historyIndex: router.state.location.state.__TSR_index };
  };
  return { button, remember };
}

/** Moves focus to an item of a list on its way to the screen, such as the one after a removed item. */
export function requestListRowFocus(detailKey: string) {
  requestWorkspaceFocus({
    area: "settings",
    selector: `[data-detail-key="${CSS.escape(detailKey)}"] button`,
  });
}

/**
 * One item of a list: a workstation, a project, a provider, a client. With `onOpen` the whole row
 * opens the item, while `children` keep their own clicks. With `expanded` it unfolds `detail` in place.
 */
export function SettingsListRow({
  icon,
  title,
  titleSuffix,
  subtitle,
  detail,
  dimmed = false,
  onOpen,
  openLabel,
  expanded,
  detailKey,
  children,
  className,
  ...rowProps
}: Omit<ComponentPropsWithoutRef<"div">, "title"> & {
  readonly icon?: ReactNode;
  readonly title: ReactNode;
  readonly titleSuffix?: ReactNode;
  readonly subtitle?: ReactNode;
  /** Shown under the row's text, in full width. */
  readonly detail?: ReactNode;
  /** Dims the name of an item that is off, so its controls stay readable. */
  readonly dimmed?: boolean;
  readonly onOpen?: (() => void) | undefined;
  readonly openLabel?: string;
  /** Set when `onOpen` shows and hides `detail` instead of leading somewhere. */
  readonly expanded?: boolean;
  /** Names the item within its page when `onOpen` leads to a page about it. */
  readonly detailKey?: string;
}) {
  const { button, remember } = useFocusOnReturn<HTMLButtonElement>(detailKey);
  return (
    <div
      data-slot="settings-list-row"
      data-detail-key={detailKey}
      {...rowProps}
      className={className}
    >
      <div
        className={cn(
          "group/list-row relative flex min-h-11 items-center gap-3 rounded-lg px-3 py-2",
          onOpen && "transition-colors duration-120 hover:bg-accent",
        )}
      >
        {icon ? (
          <span
            className={cn(
              "flex w-4 shrink-0 justify-center text-muted-foreground [&_svg:not([class*='size-'])]:size-4",
              dimmed && "opacity-60",
            )}
          >
            {icon}
          </span>
        ) : null}
        <div className="min-w-0 flex-1">
          <div className={cn("flex min-w-0 items-center gap-1.5", dimmed && "opacity-60")}>
            {onOpen ? (
              <button
                type="button"
                aria-label={openLabel}
                aria-expanded={expanded}
                ref={button}
                onClick={() => {
                  remember();
                  onOpen();
                }}
                className="min-w-0 cursor-pointer truncate text-left text-sm font-medium text-foreground outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
              >
                {title}
              </button>
            ) : (
              <span className="min-w-0 truncate text-sm font-medium text-foreground">{title}</span>
            )}
            {titleSuffix}
          </div>
          {subtitle ? (
            <div
              className={cn(
                "min-w-0 truncate text-xs text-muted-foreground",
                dimmed && "opacity-60",
              )}
            >
              {subtitle}
            </div>
          ) : null}
        </div>
        {children ? (
          <div className="relative flex shrink-0 items-center gap-1">{children}</div>
        ) : null}
        {onOpen ? (
          <ChevronRightIcon
            aria-hidden
            className={cn(
              "size-3.5 shrink-0 text-secondary-label transition-transform duration-120 motion-reduce:transition-none",
              expanded && "rotate-90",
            )}
          />
        ) : null}
      </div>
      {detail ? (
        <div className={cn("min-w-0 pe-3 pt-1 pb-3", icon ? "ps-10" : "ps-3")}>{detail}</div>
      ) : null}
    </div>
  );
}
