import { startPaletteThreadDrag } from "./CommandPalette.drag";
import { useLegendListRef } from "~/hooks/useLegendListRef";
import { useStableCallback } from "~/hooks/useStableCallback";
import { type ResolvedKeybindingsConfig } from "@t3tools/contracts";
import { LegendList, type LegendListRef } from "@legendapp/list/react";
import { CheckIcon, ChevronRightIcon } from "lucide-react";
import { type RefObject, useState } from "react";
import { T } from "gt-react";
import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";
import { shortcutLabelForCommand } from "../keybindings";
import {
  type CommandPaletteActionItem,
  type CommandPaletteGroup,
  type CommandPaletteRow,
  type CommandPaletteSubmenuItem,
} from "./CommandPalette.logic";
import {
  CommandCollection,
  CommandGroup,
  CommandGroupLabel,
  CommandItem,
  CommandList,
  CommandListHeading,
  CommandListVirtualized,
  CommandShortcut,
} from "./ui/command";
import { getVirtualizedScrollFadeClassName } from "./ui/scroll-area";
import { ProjectPinButton } from "./ProjectPinButton";
import {
  HighlightedSearchText,
  SearchMatchHintLine,
  ThreadSearchMatchExcerpt,
} from "./ThreadSearchMatch";

interface CommandPaletteResultsProps {
  emptyStateMessage?: string | undefined;
  groups: ReadonlyArray<CommandPaletteGroup>;
  highlightedItemValue?: string | null;
  isActionsOnly: boolean;
  keybindings: ResolvedKeybindingsConfig;
  onExecuteItem: (item: CommandPaletteActionItem | CommandPaletteSubmenuItem) => void;
}

function CommandPaletteEmptyState(props: {
  emptyStateMessage?: string | undefined;
  isActionsOnly: boolean;
}) {
  return (
    <div className="px-6 py-12 text-balance text-center text-muted-foreground text-sm">
      {props.emptyStateMessage ??
        (props.isActionsOnly ? (
          <T>No matching actions.</T>
        ) : (
          <T>No matching commands, projects, or threads.</T>
        ))}
    </div>
  );
}

export function CommandPaletteResults(props: CommandPaletteResultsProps) {
  if (props.groups.length === 0) {
    return <CommandPaletteEmptyState {...props} />;
  }

  return (
    <CommandList>
      {props.groups.map((group) => (
        <CommandGroup items={group.items} key={group.value}>
          {group.label ? <CommandGroupLabel>{group.label}</CommandGroupLabel> : null}
          <CommandCollection>
            {(item) =>
              item.disabled ? (
                <DisabledCommandPaletteResultRow
                  item={item}
                  key={item.value}
                  keybindings={props.keybindings}
                />
              ) : (
                <CommandPaletteResultRow
                  item={item}
                  key={item.value}
                  keybindings={props.keybindings}
                  isActive={props.highlightedItemValue === item.value}
                  onExecuteItem={props.onExecuteItem}
                />
              )
            }
          </CommandCollection>
        </CommandGroup>
      ))}
    </CommandList>
  );
}

export function scrollCommandPaletteRowIntoView(
  list: LegendListRef | null,
  rowIndex: number,
  isFirstItem: boolean,
) {
  if (isFirstItem) {
    void list?.scrollToOffset({ offset: 0, animated: false });
    return;
  }
  void list?.scrollIndexIntoView({
    index: rowIndex,
    animated: false,
    viewportMargin: { start: 24, end: 24 },
  });
}

// Keeps a mounted row's old data when it shows the same item, so typing re-renders only the
// rows whose item or position changed.
function commandPaletteRowsAreEqual(previous: CommandPaletteRow, next: CommandPaletteRow) {
  if (previous.kind === "label" || next.kind === "label") {
    return (
      previous.kind === "label" &&
      next.kind === "label" &&
      previous.label === next.label &&
      previous.first === next.first
    );
  }
  return previous.item === next.item && previous.itemIndex === next.itemIndex;
}

interface CommandPaletteVirtualizedResultsProps extends Omit<CommandPaletteResultsProps, "groups"> {
  rows: ReadonlyArray<CommandPaletteRow>;
  listRef: RefObject<LegendListRef | null>;
}

/** Pass flat items with virtualized to Command, scroll highlights via listRef, and handle Enter for
 * unmounted rows. */
export function CommandPaletteVirtualizedResults(props: CommandPaletteVirtualizedResultsProps) {
  const { listRef } = props;
  // The palette rebuilds its handler every render; a stable one keeps rows from re-rendering.
  const onExecuteItem = useStableCallback(props.onExecuteItem);
  const [scrollFade, setScrollFade] = useState({ top: false, bottom: false });
  const updateScrollFade = () => {
    const metrics = listRef.current?.getState();
    if (!metrics) return;
    const top = !metrics.isAtStart;
    const bottom = !metrics.isAtEnd;
    setScrollFade((current) =>
      current.top === top && current.bottom === bottom ? current : { top, bottom },
    );
  };
  const scrollRef = useLegendListRef(listRef, updateScrollFade);
  // Kept rows re-render only when this changes, so it holds everything rows read besides their item.
  const rowInputs = {
    highlightedItemValue: props.highlightedItemValue,
    keybindings: props.keybindings,
  };

  if (props.rows.length === 0) {
    return <CommandPaletteEmptyState {...props} />;
  }

  return (
    <CommandListVirtualized>
      <LegendList<CommandPaletteRow>
        ref={scrollRef}
        data={props.rows}
        initialScrollOffset={0}
        keyExtractor={(row) => row.key}
        itemsAreEqual={commandPaletteRowsAreEqual}
        getItemType={(row) => row.kind}
        extraData={rowInputs}
        renderItem={({ item: row }) =>
          row.kind === "label" ? (
            <div className={row.first ? undefined : "pt-2"}>
              <CommandListHeading>{row.label}</CommandListHeading>
            </div>
          ) : row.itemIndex === null ? (
            <DisabledCommandPaletteResultRow item={row.item} keybindings={props.keybindings} />
          ) : (
            <CommandPaletteResultRow
              index={row.itemIndex}
              item={row.item}
              keybindings={props.keybindings}
              isActive={props.highlightedItemValue === row.item.value}
              onExecuteItem={onExecuteItem}
            />
          )
        }
        estimatedItemSize={36}
        drawDistance={400}
        onLayout={updateScrollFade}
        onScroll={updateScrollFade}
        onReady={updateScrollFade}
        // Legend counts style padding (not class padding) in its size, end state and row positions.
        style={{ paddingTop: 6, paddingBottom: 6 }}
        contentContainerClassName="px-1.5"
        className={cn(
          "min-h-0 scroll-py-6 overflow-x-hidden overscroll-y-contain [&::-webkit-scrollbar-track]:my-2",
          getVirtualizedScrollFadeClassName(scrollFade),
        )}
      />
    </CommandListVirtualized>
  );
}

const ROW_CLASS = "group/palette-row";
const DETAIL_CLASS = "min-w-0 truncate text-secondary-label text-xs";

/** One line: what it is, then what tells it apart, then its state, key or next step. */
function CommandPaletteRowContent({
  item,
  keybindings,
}: {
  item: CommandPaletteActionItem | CommandPaletteSubmenuItem;
  keybindings: ResolvedKeybindingsConfig;
}) {
  const { title, threadContentMatch: message, matchHint } = item;
  const shortcutLabel = item.shortcutCommand
    ? shortcutLabelForCommand(keybindings, item.shortcutCommand)
    : null;
  return (
    <>
      {item.icon ? <span className="flex size-4 shrink-0 items-center">{item.icon}</span> : null}
      <span
        className={cn(
          "min-w-0 truncate",
          message && "max-w-2/5 shrink-0",
          // A conversation steps back until it has news for the user, as in the sidebar.
          item.threadRef &&
            "text-muted-foreground group-has-data-emphasized/palette-row:font-medium group-has-data-emphasized/palette-row:text-foreground group-data-active/palette-row:text-foreground",
        )}
        dir={typeof title === "string" ? textDirection(title) : undefined}
      >
        {typeof title === "string" ? (
          <HighlightedSearchText text={title} ranges={item.titleRanges ?? []} />
        ) : (
          title
        )}
      </span>
      {message ? (
        <>
          <span className={cn(DETAIL_CLASS, "flex-1")}>
            <ThreadSearchMatchExcerpt match={message} />
          </span>
          <span className={cn(DETAIL_CLASS, "max-w-1/4 shrink-0 max-sm:hidden")}>
            {item.description}
          </span>
        </>
      ) : (
        <span
          className={cn(
            DETAIL_CLASS,
            "ms-auto max-w-1/2 shrink-[3]",
            // On a phone the project's icon has to do, so the title can be read.
            item.threadRef && !matchHint && "max-sm:invisible max-sm:w-0",
          )}
        >
          {matchHint ? <SearchMatchHintLine hint={matchHint} /> : item.description}
        </span>
      )}
      {item.trailing}
      {item.kind === "action" && item.checked ? (
        <CheckIcon aria-hidden className="size-4 shrink-0" />
      ) : null}
      {item.kind === "action" && item.pin ? (
        <span className="flex shrink-0">
          <ProjectPinButton
            name={item.pin.name}
            pinned={item.pin.pinned}
            onToggle={item.pin.toggle}
            shortcutLabel={shortcutLabelForCommand(keybindings, "thread.pin")}
          />
        </span>
      ) : null}
      {shortcutLabel ? <CommandShortcut>{shortcutLabel}</CommandShortcut> : null}
      {item.kind === "submenu" ? (
        <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-icon-muted" />
      ) : null}
    </>
  );
}

function DisabledCommandPaletteResultRow(props: {
  item: CommandPaletteActionItem | CommandPaletteSubmenuItem;
  keybindings: ResolvedKeybindingsConfig;
}) {
  return (
    <div
      className={cn(
        ROW_CLASS,
        "flex min-h-11 select-none items-center gap-2 px-2 text-sm opacity-64 sm:min-h-9",
      )}
    >
      <CommandPaletteRowContent item={props.item} keybindings={props.keybindings} />
    </div>
  );
}

function CommandPaletteResultRow(props: {
  index?: number;
  item: CommandPaletteActionItem | CommandPaletteSubmenuItem;
  isActive: boolean;
  keybindings: ResolvedKeybindingsConfig;
  onExecuteItem: (item: CommandPaletteActionItem | CommandPaletteSubmenuItem) => void;
}) {
  const { item } = props;
  return (
    <CommandItem
      {...(props.index === undefined ? {} : { index: props.index })}
      className={ROW_CLASS}
      value={item.value}
      active={props.isActive}
      {...(item.kind === "action" && item.checked !== undefined
        ? { "aria-checked": item.checked }
        : {})}
      onPointerDown={(event) => {
        if (item.threadRef) {
          startPaletteThreadDrag(
            event.nativeEvent,
            item.threadRef,
            typeof item.title === "string" ? item.title : "Thread",
          );
        }
      }}
      onMouseDown={(event) => {
        event.preventDefault();
      }}
      onClick={() => {
        props.onExecuteItem(item);
      }}
    >
      <CommandPaletteRowContent item={item} keybindings={props.keybindings} />
    </CommandItem>
  );
}
