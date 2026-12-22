import tailwindcss from "@tailwindcss/vite";
import type { Plugin } from "vite-plus";

// The styled element may carry other conditions, such as `:is(.dark *)`, in nested parentheses.
const GROUP_HOVER =
  /(?<=(?:^|[{},])\s*)((?:\\.|\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)|[^\\\s,{}()>+~])+):is\((:where\(\.group(?:\\\/[\w-]+)?\):hover) \*\)/g;

/** `.x:is(:where(.group):hover *)` as `:where(.group):hover .x`: the same elements, equally specific. */
export function flattenGroupHover(css: string) {
  return css.replace(GROUP_HOVER, "$2 $1");
}

// The rule Tailwind writes for `group-hover:` names no class for the element it styles, so Chromium
// restyles everything inside a group each time the pointer enters or leaves it.
function flattenGroupHoverPlugin(): Plugin {
  return {
    name: "t3code:flatten-group-hover",
    apply: "build",
    enforce: "pre",
    transform: {
      filter: { id: /\.css$/ },
      handler: (css) => ({ code: flattenGroupHover(css), map: null }),
    },
  };
}

export function tailwindPlugins(bundledDev: boolean) {
  const plugins = tailwindcss();
  if (bundledDev) {
    for (const plugin of plugins) {
      // Rolldown lacks Vite ModuleNodes/server; bundled dev rebuilds from addWatchFile dependencies instead.
      delete plugin.hotUpdate;
    }
  }
  return [...plugins, flattenGroupHoverPlugin()];
}
