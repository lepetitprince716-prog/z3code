import type { HtmlTagDescriptor, Plugin } from "vite-plus";

export interface BuiltChunk {
  readonly type: "chunk";
  readonly fileName: string;
  readonly facadeModuleId: string | null;
  readonly imports: readonly string[];
}

/** Every script the modules matching `entries` need before they run, each entry's own chunk first. */
export function staticScripts(
  bundle: Readonly<Record<string, BuiltChunk | { readonly type: "asset" }>>,
  entries: readonly string[],
): string[] {
  const files = new Set<string>();
  const visit = (fileName: string) => {
    const chunk = bundle[fileName];
    if (chunk?.type !== "chunk" || files.has(fileName)) return;
    files.add(fileName);
    for (const imported of chunk.imports) visit(imported);
  };
  for (const entry of entries) {
    const chunk = Object.values(bundle).find(
      (file) => file.type === "chunk" && file.facadeModuleId?.endsWith(entry),
    );
    if (chunk?.type !== "chunk") throw new Error(`No chunk starts at ${entry}`);
    visit(chunk.fileName);
  }
  return [...files];
}

/**
 * Announces the scripts of the app and of the route nearly every page shows. Without it the browser
 * learns of the route's scripts only once the app's own have run, a round trip later on a remote
 * workstation.
 */
export function preloadRoutePlugin(entries: readonly string[]): Plugin {
  let base = "/";
  return {
    name: "t3code:preload-route",
    apply: "build",
    configResolved(config) {
      base = config.base;
    },
    transformIndexHtml: {
      order: "post",
      handler: (_html, { bundle }) =>
        staticScripts(bundle ?? {}, entries).map((fileName): HtmlTagDescriptor => ({
          tag: "link",
          attrs: { rel: "modulepreload", crossorigin: true, href: `${base}${fileName}` },
          injectTo: "head",
        })),
    },
  };
}
