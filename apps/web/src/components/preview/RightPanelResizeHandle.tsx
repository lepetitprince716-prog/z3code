import { useGT } from "gt-react";

import type { PreviewPanelInlineSize } from "~/hooks/usePreviewPanelInlineSize";

const KEYBOARD_STEP = 16;

/** The panel's left edge: drag it, or step it with the arrow keys. */
export function RightPanelResizeHandle({ size }: { readonly size: PreviewPanelInlineSize }) {
  const gt = useGT();
  const { width, minWidth, maxWidth, setWidth, handlers } = size;
  return (
    <div
      role="separator"
      aria-label={gt`Panel width`}
      aria-orientation="vertical"
      aria-valuenow={Math.round(width)}
      aria-valuemin={minWidth}
      aria-valuemax={maxWidth}
      tabIndex={0}
      onKeyDown={(event) => {
        const next = {
          ArrowLeft: width + KEYBOARD_STEP,
          ArrowRight: width - KEYBOARD_STEP,
          Home: minWidth,
          End: maxWidth,
        }[event.key];
        if (next === undefined || event.altKey || event.ctrlKey || event.metaKey) return;
        event.preventDefault();
        setWidth(next);
      }}
      className="group absolute inset-y-0 left-0 z-40 w-1 cursor-col-resize touch-none outline-none select-none any-pointer-coarse:w-2"
      {...handlers}
    >
      <span
        aria-hidden
        className="pointer-events-none absolute inset-y-0 left-0 w-px -translate-x-1/2 bg-transparent transition-colors duration-150 group-hover:bg-border group-focus-visible:w-0.5 group-focus-visible:bg-ring group-active:bg-ring"
      />
    </div>
  );
}
