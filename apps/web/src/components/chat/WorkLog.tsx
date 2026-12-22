import {
  createContext,
  use,
  useId,
  useLayoutEffect,
  useRef,
  type ComponentProps,
  type ReactNode,
} from "react";
import { ChevronRightIcon } from "lucide-react";
import { cn } from "../../lib/utils";

/** Every card in the timeline: one tone, no frame. */
export const timelineCardClassName = "mx-1 min-w-0 rounded-xl bg-muted p-3 text-sm";

const GroupedRows = createContext(false);

/** Groups may span virtualized timeline items. Each part owns its trailing space. */
export function WorkLogBlock({
  layout = "standalone",
  continues = false,
  children,
}: {
  layout?: "standalone" | "group-header" | "group-content";
  continues?: boolean | undefined;
  children: ReactNode;
}) {
  return (
    <div
      className={
        continues || layout === "group-header"
          ? "pb-0"
          : layout === "group-content"
            ? "pb-1"
            : "pb-2"
      }
    >
      {children}
    </div>
  );
}

export function WorkLogList({ children }: { children: ReactNode }) {
  return (
    <GroupedRows value>
      <div className="flex min-w-0 flex-col">{children}</div>
    </GroupedRows>
  );
}

/** The one mark for a row that opens. It follows the row's label. */
export function DisclosureChevron({ expanded }: { readonly expanded: boolean }) {
  return (
    <ChevronRightIcon
      aria-hidden
      className={cn(
        "size-3.5 shrink-0 text-icon-muted motion-safe:transition-transform motion-safe:duration-120",
        expanded && "rotate-90",
      )}
    />
  );
}

export function WorkLogFailure({ children }: { readonly children: ReactNode }) {
  return <span className="shrink-0 text-error-foreground">{children}</span>;
}

type RowContent = {
  icon?: ReactNode;
  label: ReactNode;
  /** A word after the label that a cut-off label must not hide, such as "Failed". */
  status?: ReactNode;
  trailing?: ReactNode;
  wrapLabel?: boolean;
  /** Set on rows that open. */
  expanded?: boolean | undefined;
};

const focusRingClassName =
  "rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

type LineProps = Omit<ComponentProps<"div">, "className" | "style" | "children">;

function WorkLogLine({
  icon,
  label,
  status,
  trailing,
  wrapLabel,
  expanded,
  ...lineProps
}: RowContent & LineProps) {
  return (
    <div
      {...lineProps}
      className={cn(
        "flex min-h-6 min-w-0 gap-2 text-sm leading-relaxed select-none [&_*]:select-none",
        wrapLabel ? "items-baseline" : "items-center",
        lineProps.role === "button" && focusRingClassName,
      )}
    >
      <div className="flex min-w-0 flex-1 items-baseline gap-3">
        {icon ? (
          <span className="relative w-4 shrink-0 leading-0">
            <span className="-mx-1 inline-block size-6 overflow-hidden align-[calc(0.5cap_-_0.75rem)]">
              <span className="flex size-full items-center justify-center">{icon}</span>
            </span>
          </span>
        ) : null}
        <div
          className={cn(
            "flex min-w-0 flex-1 gap-1 text-muted-foreground",
            expanded !== undefined && "group-hover/timeline-row:text-foreground",
            wrapLabel ? "items-start" : "items-center",
          )}
        >
          <div className={cn("min-w-0", !wrapLabel && "truncate [&_*]:whitespace-nowrap")}>
            {label}
          </div>
          {status}
          {expanded === undefined ? null : (
            <span className="flex h-[1lh] shrink-0 items-center">
              <DisclosureChevron expanded={expanded} />
            </span>
          )}
        </div>
      </div>
      {trailing}
    </div>
  );
}

function useRowClassName(interactive: boolean, focusable = interactive) {
  const grouped = use(GroupedRows);
  return cn(
    "group/timeline-row relative w-full min-w-0 rounded-md px-1 text-left transition-colors duration-120",
    grouped ? "py-0" : "py-0.5",
    interactive && "cursor-pointer",
    focusable && focusRingClassName,
  );
}

export function WorkLogButton({
  icon,
  label,
  status,
  trailing,
  wrapLabel = false,
  expanded,
  ...buttonProps
}: RowContent & Omit<ComponentProps<"button">, "className" | "style" | "children">) {
  const className = useRowClassName(true);
  return (
    <button {...buttonProps} type="button" aria-expanded={expanded} className={className}>
      <WorkLogLine
        icon={icon}
        label={label}
        status={status}
        trailing={trailing}
        wrapLabel={wrapLabel}
        expanded={expanded}
      />
    </button>
  );
}

type RowProps = Omit<ComponentProps<"div">, "className" | "style"> & {
  toggle?: LineProps | undefined;
};

/**
 * Div disclosure permits selectable detail and nested actions. `toggle` goes on
 * the header line only: assistive tech hides a button's children.
 */
export function WorkLogRow({
  icon,
  label,
  status,
  trailing,
  wrapLabel = false,
  expanded,
  toggle,
  children,
  ...rowProps
}: RowContent & RowProps) {
  const className = useRowClassName(rowProps.onClick !== undefined, false);
  const detailsId = useId();
  return (
    <div {...rowProps} className={className}>
      <WorkLogLine
        aria-controls={toggle ? detailsId : undefined}
        {...toggle}
        icon={icon}
        label={label}
        status={status}
        trailing={trailing}
        wrapLabel={wrapLabel}
        expanded={expanded}
      />
      {toggle ? <div id={detailsId}>{children}</div> : children}
    </div>
  );
}

const LIVE_EDGE_PX = 4;

export function WorkLogDetails({
  children,
  kind = "text",
  followLive = false,
}: {
  children: ReactNode;
  kind?: "text" | "panel" | "compact-panel" | "media";

  followLive?: boolean;
}) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const atLiveEdgeRef = useRef(true);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- pins the scroller's scrollTop to the bottom after each commit while following live output
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (followLive && atLiveEdgeRef.current && scroller) {
      scroller.scrollTop = scroller.scrollHeight;
    }
  });
  return (
    <div
      ref={scrollerRef}
      onScroll={(event) => {
        const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
        atLiveEdgeRef.current = scrollHeight - scrollTop - clientHeight <= LIVE_EDGE_PX;
      }}
      className={cn(
        "cursor-auto",
        kind === "text"
          ? "ms-7 flex max-h-96 flex-col gap-3 overflow-auto py-1 select-text"
          : kind === "panel"
            ? "ms-7 mt-1 mb-2"
            : kind === "compact-panel"
              ? "ms-7 my-1"
              : "ms-7 mt-1 mb-2",
      )}
      onClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
    >
      {children}
    </div>
  );
}
