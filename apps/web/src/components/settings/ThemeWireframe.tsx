import { cn } from "../../lib/utils";
import { attentionMarkOf } from "../../themePalette";
import type { ThemeCardPreviewColors } from "./ThemePreviewCircles";

function ThemeWireframePane({
  colors,
  clip,
}: {
  colors: ThemeCardPreviewColors;
  clip?: "left" | "right" | undefined;
}) {
  const line = colors.border;
  const attention = attentionMarkOf(colors);
  const text = `color-mix(in srgb, ${colors.text} 22%, transparent)`;
  return (
    <span
      className="absolute inset-0"
      style={
        clip === undefined
          ? undefined
          : {
              clipPath:
                clip === "left"
                  ? "polygon(0 0, calc(50% - 1px) 0, calc(50% - 1px) 100%, 0 100%)"
                  : "polygon(calc(50% + 1px) 0, 100% 0, 100% 100%, calc(50% + 1px) 100%)",
            }
      }
    >
      <span className="absolute inset-0" style={{ backgroundColor: colors.canvas }} />
      <span
        className="absolute inset-y-0 left-0 flex w-[26%] flex-col justify-start gap-1.5 px-1.5 @max-[12rem]/wireframe:px-0.5 pt-2"
        style={{ backgroundColor: colors.sidebar }}
      >
        {[58, 82, 70, 46].map((width, row) => (
          <span
            className="flex h-3.5 items-center gap-1.5 rounded-sm px-1.5 @max-[12rem]/wireframe:gap-0.5 @max-[12rem]/wireframe:px-0.5"
            key={width}
            style={row === 1 ? { backgroundColor: colors.sidebarRowSelected } : undefined}
          >
            <span
              className="h-1 rounded-full"
              style={{ backgroundColor: text, width: `${width}%` }}
            />
            {row === 0 ? (
              <span
                className="ms-auto size-1.5 shrink-0 @max-[12rem]/wireframe:size-1 rounded-full"
                style={{ backgroundColor: attention }}
              />
            ) : null}
          </span>
        ))}
      </span>

      <span
        className="absolute right-[10%] top-[12%] h-[13%] w-[32%] rounded-md"
        style={{ backgroundColor: colors.messageSurface }}
      />
      {[46, 52, 30].map((width, row) => (
        <span
          className="absolute left-[34%] h-1 rounded-full"
          key={width}
          style={{ backgroundColor: text, top: `${36 + row * 10}%`, width: `${width}%` }}
        />
      ))}

      <span
        className="absolute bottom-[8%] left-[34%] right-[10%] flex h-[17%] items-center justify-end rounded-md border px-1.5"
        style={{ backgroundColor: colors.surface, borderColor: line }}
      >
        <span
          className="block aspect-square h-[56%] rounded-full"
          style={{ backgroundColor: colors.messageAction }}
        />
      </span>
    </span>
  );
}

export function ThemeWireframe({
  className,
  panes,
}: {
  className?: string;
  panes: ReadonlyArray<{ colors: ThemeCardPreviewColors; clip?: "left" | "right" }>;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "@container/wireframe relative block w-full overflow-hidden rounded-lg border border-border forced-color-adjust-none",
        className,
      )}
    >
      {panes.map((pane) => (
        <ThemeWireframePane clip={pane.clip} colors={pane.colors} key={pane.clip ?? "pane"} />
      ))}
    </span>
  );
}
