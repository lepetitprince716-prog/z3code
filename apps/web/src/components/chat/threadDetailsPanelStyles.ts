const HOVER_SURFACE_CLASS =
  "bg-transparent hover:bg-accent data-pressed:bg-accent data-popup-open:bg-accent";

export const THREAD_DETAILS_PANEL_ROW_CONTENT_CLASS = "gap-2.5 px-2.5 text-left";

export const THREAD_DETAILS_PANEL_LABEL_CLASS =
  "[text-box:trim-both_cap_alphabetic] overflow-x-clip overflow-y-visible";

/** The one row of the details card: 28px tall, 40px under a finger. */
const ROW_HEIGHT_CLASS = "h-7 pointer-coarse:h-10";

const CONTROL_CLASS = `${ROW_HEIGHT_CLASS} min-w-0 rounded-md border-transparent ${THREAD_DETAILS_PANEL_ROW_CONTENT_CLASS} text-sm text-foreground`;

export const THREAD_DETAILS_PANEL_ROW_CLASS = `${CONTROL_CLASS} w-full justify-start ${HOVER_SURFACE_CLASS}`;

export const THREAD_DETAILS_PANEL_SELECT_ROW_CLASS = `${THREAD_DETAILS_PANEL_ROW_CLASS} gap-0 px-0`;

export const THREAD_DETAILS_PANEL_SELECT_LABEL_CLASS = `flex h-full min-w-0 flex-1 items-center ${THREAD_DETAILS_PANEL_ROW_CONTENT_CLASS}`;

export const THREAD_DETAILS_PANEL_SELECT_ICON_CLASS =
  "flex h-full w-7.5 shrink-0 items-center justify-center";

export const THREAD_DETAILS_PANEL_LOCKED_ROW_CLASS = `${ROW_HEIGHT_CLASS} w-full min-w-0 justify-start rounded-md border border-transparent ${THREAD_DETAILS_PANEL_ROW_CONTENT_CLASS} text-sm text-foreground`;

export const THREAD_DETAILS_PANEL_ICON_CLASS = "size-4 shrink-0 text-icon-muted";

export const THREAD_DETAILS_PANEL_CHEVRON_CLASS = "size-3.5 shrink-0 text-icon-muted";

export const THREAD_DETAILS_PANEL_ICON_ACTION_CLASS = `size-6 justify-center rounded-md border-transparent p-0 text-muted-foreground hover:text-foreground ${HOVER_SURFACE_CLASS}`;

export const THREAD_DETAILS_PANEL_META_ACTION_CLASS = `h-6 gap-1 rounded-md border-transparent px-1.5 text-xs text-muted-foreground hover:text-foreground ${HOVER_SURFACE_CLASS}`;

export const THREAD_DETAILS_PANEL_SPLIT_GROUP_CLASS = "flex w-full items-center";

export const THREAD_DETAILS_PANEL_SPLIT_PRIMARY_CLASS = `${CONTROL_CLASS} flex-1 justify-start ${HOVER_SURFACE_CLASS}`;

export const THREAD_DETAILS_PANEL_SPLIT_SECONDARY_CLASS = `${CONTROL_CLASS} w-8 justify-center px-0 ${HOVER_SURFACE_CLASS}`;
