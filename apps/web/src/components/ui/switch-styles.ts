/**
 * Off is a hollow track, on a filled one, so the state reads without colour. A menu row draws the
 * same switch.
 */
export const SWITCH_TRACK_CLASS =
  "group/switch inline-flex h-5 w-9 shrink-0 items-center rounded-full border border-foreground/55 p-0.5 transition-colors data-checked:not-data-mixed:border-primary data-checked:not-data-mixed:bg-primary data-disabled:opacity-64 data-[size=sm]:h-4 data-[size=sm]:w-7";

export const SWITCH_THUMB_CLASS =
  "pointer-events-none block aspect-square h-full rounded-full bg-foreground/55 transition-[translate,background-color] motion-reduce:transition-[background-color] group-data-checked/switch:bg-primary-foreground group-data-checked/switch:translate-x-4 group-data-[size=sm]/switch:group-data-checked/switch:translate-x-3 group-data-mixed/switch:bg-foreground/55 group-data-mixed/switch:translate-x-2 group-data-[size=sm]/switch:group-data-mixed/switch:translate-x-1.5";
