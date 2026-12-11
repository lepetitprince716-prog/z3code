import { isWindowsAbsolutePath } from "@t3tools/shared/path";

export interface MediaReference {
  readonly kind: "file";
  readonly path: string;
  readonly relativePath?: string;
}

function absolutePathParts(path: string) {
  const windows = isWindowsAbsolutePath(path) || path.startsWith("//");
  const normalized = windows ? path.replaceAll("\\", "/") : path;
  const prefix = windows
    ? /^(?:[a-z]:\/|\/\/[^/]+\/[^/]+(?:\/|$))/i.exec(normalized)?.[0]
    : normalized.startsWith("/")
      ? "/"
      : undefined;
  if (!prefix) return undefined;

  const segments: string[] = [];
  for (const segment of normalized.slice(prefix.length).split("/")) {
    if (!segment || segment === ".") continue;
    if (segment === "..") segments.pop();
    else segments.push(segment);
  }
  const root = prefix.replace(/\/$/, "");
  return { root: windows ? root.toLowerCase() : root, segments, windows };
}

export function mediaFileReference(path: string, workspaceRoot?: string | null): MediaReference {
  const target = absolutePathParts(path);
  const workspace = workspaceRoot ? absolutePathParts(workspaceRoot) : undefined;
  if (
    !target ||
    !workspace ||
    target.windows !== workspace.windows ||
    target.root !== workspace.root ||
    target.segments.length <= workspace.segments.length ||
    !workspace.segments.every((segment, index) =>
      workspace.windows
        ? segment.toLowerCase() === target.segments[index]?.toLowerCase()
        : segment === target.segments[index],
    )
  ) {
    return { kind: "file", path };
  }
  return {
    kind: "file",
    path,
    relativePath: target.segments.slice(workspace.segments.length).join("/"),
  };
}

export function mediaReferenceFileName(reference: MediaReference): string | undefined {
  const windows = isWindowsAbsolutePath(reference.path) || reference.path.startsWith("//");
  return reference.path.split(windows ? /[\\/]/ : "/").at(-1) || undefined;
}
