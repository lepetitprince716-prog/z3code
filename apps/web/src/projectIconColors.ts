import type { ProjectIconColor } from "@t3tools/contracts";
import { msg, type Msg } from "gt-react";

// By color scheme rather than the `dark` class: a theme's sidebar can be dark beside a light page.
export const PROJECT_ICON_COLORS: ReadonlyArray<{
  readonly value: ProjectIconColor;
  readonly label: string | Msg;
  readonly className: string;
  readonly swatchClassName: string;
}> = [
  {
    value: "gray",
    label: msg({ context: "colour name, project icon colour" })`Gray`,
    className: "text-[light-dark(var(--color-gray-800),var(--color-gray-400))]",
    swatchClassName: "bg-gray-500",
  },
  {
    value: "red",
    label: msg({ context: "colour name, project icon colour" })`Red`,
    className: "text-[light-dark(var(--color-red-800),var(--color-red-300))]",
    swatchClassName: "bg-red-500",
  },
  {
    value: "orange",
    label: msg({ context: "colour name, project icon colour" })`Orange`,
    className: "text-[light-dark(var(--color-orange-800),var(--color-orange-400))]",
    swatchClassName: "bg-orange-500",
  },
  {
    value: "amber",
    label: msg({ context: "colour name, project icon colour" })`Amber`,
    className: "text-[light-dark(var(--color-amber-800),var(--color-amber-400))]",
    swatchClassName: "bg-amber-500",
  },
  {
    value: "yellow",
    label: msg({ context: "colour name, project icon colour" })`Yellow`,
    className: "text-[light-dark(var(--color-yellow-800),var(--color-yellow-400))]",
    swatchClassName: "bg-yellow-500",
  },
  {
    value: "lime",
    label: msg({ context: "colour name, project icon colour" })`Lime`,
    className: "text-[light-dark(var(--color-lime-800),var(--color-lime-400))]",
    swatchClassName: "bg-lime-500",
  },
  {
    value: "green",
    label: msg({ context: "colour name, project icon colour" })`Green`,
    className: "text-[light-dark(var(--color-green-800),var(--color-green-400))]",
    swatchClassName: "bg-green-500",
  },
  {
    value: "emerald",
    label: msg({ context: "colour name, project icon colour" })`Emerald`,
    className: "text-[light-dark(var(--color-emerald-800),var(--color-emerald-400))]",
    swatchClassName: "bg-emerald-500",
  },
  {
    value: "teal",
    label: msg({ context: "colour name, project icon colour" })`Teal`,
    className: "text-[light-dark(var(--color-teal-800),var(--color-teal-400))]",
    swatchClassName: "bg-teal-500",
  },
  {
    value: "cyan",
    label: msg({ context: "colour name, project icon colour" })`Cyan`,
    className: "text-[light-dark(var(--color-cyan-800),var(--color-cyan-400))]",
    swatchClassName: "bg-cyan-500",
  },
  {
    value: "sky",
    label: msg({ context: "colour name, project icon colour" })`Sky`,
    className: "text-[light-dark(var(--color-sky-800),var(--color-sky-400))]",
    swatchClassName: "bg-sky-500",
  },
  {
    value: "blue",
    label: msg({ context: "colour name, project icon colour" })`Blue`,
    className: "text-[light-dark(var(--color-blue-800),var(--color-blue-400))]",
    swatchClassName: "bg-blue-500",
  },
  {
    value: "indigo",
    label: msg({ context: "colour name, project icon colour" })`Indigo`,
    className: "text-[light-dark(var(--color-indigo-800),var(--color-indigo-300))]",
    swatchClassName: "bg-indigo-500",
  },
  {
    value: "violet",
    label: msg({ context: "colour name, project icon colour" })`Violet`,
    className: "text-[light-dark(var(--color-violet-800),var(--color-violet-300))]",
    swatchClassName: "bg-violet-500",
  },
  {
    value: "purple",
    label: msg({ context: "colour name, project icon colour" })`Purple`,
    className: "text-[light-dark(var(--color-purple-800),var(--color-purple-300))]",
    swatchClassName: "bg-purple-500",
  },
  {
    value: "fuchsia",
    label: msg({ context: "colour name, project icon colour" })`Fuchsia`,
    className: "text-[light-dark(var(--color-fuchsia-800),var(--color-fuchsia-400))]",
    swatchClassName: "bg-fuchsia-500",
  },
  {
    value: "pink",
    label: msg({ context: "colour name, project icon colour" })`Pink`,
    className: "text-[light-dark(var(--color-pink-800),var(--color-pink-300))]",
    swatchClassName: "bg-pink-500",
  },
  {
    value: "rose",
    label: msg({ context: "colour name, project icon colour" })`Rose`,
    className: "text-[light-dark(var(--color-rose-800),var(--color-rose-300))]",
    swatchClassName: "bg-rose-500",
  },
];

const PROJECT_ICON_COLOR_CLASSES = Object.fromEntries(
  PROJECT_ICON_COLORS.map(({ value, className }) => [value, className]),
) as Record<ProjectIconColor, string>;

export function projectIconColorClassName(color: ProjectIconColor): string {
  return PROJECT_ICON_COLOR_CLASSES[color];
}
