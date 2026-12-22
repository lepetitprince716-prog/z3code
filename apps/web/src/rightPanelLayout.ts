/** Narrower than this, the panel opens over the conversation instead of beside it. */
export const RIGHT_PANEL_INLINE_LAYOUT_MEDIA_QUERY = "(max-width: 1099px)";
/** Narrower than this (`max-md`), the panel covers the whole window. */
export const RIGHT_PANEL_FULL_SCREEN_MEDIA_QUERY = "(max-width: 767px)";

export type ThreadPanelPresentation = "inline" | "popover";
