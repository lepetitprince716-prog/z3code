import type { HtmlTagDescriptor, Plugin } from "vite-plus";

import { ROUTE_SCRIPTS_ID } from "../src/lib/routeScripts";

interface BuiltChunk {
  readonly type: "chunk";
  readonly fileName: string;
  readonly facadeModuleId: string | null;
  readonly imports: readonly string[];
}

type BuiltFiles = Readonly<Record<string, BuiltChunk | { readonly type: "asset" }>>;

/** Every script the module at `entry` needs before it runs. */
function staticScripts(bundle: BuiltFiles, entry: string): Set<string> {
  const files = new Set<string>();
  const visit = (fileName: string) => {
    const chunk = bundle[fileName];
    if (chunk?.type !== "chunk" || files.has(fileName)) return;
    files.add(fileName);
    for (const imported of chunk.imports) visit(imported);
  };
  const chunk = Object.values(bundle).find(
    (file) => file.type === "chunk" && file.facadeModuleId?.endsWith(entry),
  );
  if (chunk?.type !== "chunk") throw new Error(`No chunk starts at ${entry}`);
  visit(chunk.fileName);
  return files;
}

/**
 * Announces the scripts of `app` and lists what `route`, the one nearly every page shows, needs
 * beyond them. Without the list the browser learns of the route's scripts only once the app's own
 * have run, a round trip later on a remote workstation. A template is inert, so the page decides
 * when to download what it lists.
 */
export function preloadTags(
  bundle: BuiltFiles,
  base: string,
  app: string,
  route: string,
): HtmlTagDescriptor[] {
  const links = (files: readonly string[]) =>
    files.map((fileName): HtmlTagDescriptor => ({
      tag: "link",
      attrs: { rel: "modulepreload", crossorigin: true, href: `${base}${fileName}` },
      injectTo: "head",
    }));
  const appScripts = staticScripts(bundle, app);
  const routeScripts = [...staticScripts(bundle, route)].filter((file) => !appScripts.has(file));
  return [
    ...links([...appScripts]),
    {
      tag: "template",
      attrs: { id: ROUTE_SCRIPTS_ID },
      children: links(routeScripts),
      injectTo: "head",
    },
  ];
}

export function preloadRoutePlugin(app: string, route: string): Plugin {
  let base = "/";
  return {
    name: "t3code:preload-route",
    apply: "build",
    configResolved(config) {
      base = config.base;
    },
    transformIndexHtml: {
      order: "post",
      handler: (_html, { bundle }) => preloadTags(bundle ?? {}, base, app, route),
    },
  };
}
