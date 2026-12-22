/** On a phone a menu is a sheet, so the page behind it dims and takes the tap that closes it. */
export const POPUP_SHEET_BACKDROP_CLASS =
  "dialog-backdrop fixed inset-0 z-[130] transition-opacity duration-160 data-ending-style:opacity-0 data-ending-style:duration-100 data-starting-style:opacity-0 sm:hidden";

export const POPUP_GROUP_LABEL_CLASS =
  "flex min-h-7 items-center px-2 text-secondary-label text-xs";

/** The filter field on top of a menu or picker: an icon, the text, no box of its own. */
export const POPUP_SEARCH_CLASS =
  "flex h-11 min-w-0 shrink-0 cursor-text items-center gap-2 px-3 sm:h-9";

export const POPUP_SEARCH_INPUT_CLASS =
  "flex min-w-0 flex-1 bg-transparent text-base sm:text-sm pointer-coarse:text-base [&_input]:h-full [&_input]:px-0 [&_input]:font-sans";
