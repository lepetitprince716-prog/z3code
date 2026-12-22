import type {
  SidebarRowItemId,
  SidebarRowLayout,
  SidebarRowToken,
  SidebarRowVisibleLine,
} from "@t3tools/client-runtime/thread-row-layout";

export * from "@t3tools/client-runtime/thread-row-layout";

const SHARED_TEXT_CLASS_NAME = "min-w-0 max-w-max basis-0 grow-[100]";

/**
 * Text items split a crowded line evenly and give back what they don't need, so a short branch
 * keeps its full width beside a long project name. Spacers get only what the text leaves over.
 */
export function sidebarRowItemFlexClassName(token: SidebarRowToken, titleStretches: boolean) {
  switch (token.id) {
    case "spacer":
      return "min-w-0 flex-1";
    case "title":
      // A crowded line still leaves the title a few characters.
      return titleStretches
        ? "min-w-12 basis-0 grow-[100]"
        : "min-w-12 max-w-max basis-0 grow-[100]";
    case "projectName":
      return SHARED_TEXT_CLASS_NAME;
    case "branch":
    case "environment":
      return token.form === "compact" ? "shrink-0" : SHARED_TEXT_CLASS_NAME;
    default:
      return "shrink-0";
  }
}

/** `outline` rows sit under a thread group, `folder` rows under a project; `slim` rows are done or snoozed. */
export type SidebarRowVariant = "card" | "slim" | "folder" | "folder-multiline" | "outline";

type SidebarRowLines = Readonly<Record<SidebarRowVisibleLine, ReadonlyArray<SidebarRowToken>>>;

const itemToken = (id: SidebarRowItemId): SidebarRowToken => ({ id, form: null, key: id });

/** What a row draws. A row under a heading leaves out what the heading already says. */
export function sidebarRowLines(
  variant: SidebarRowVariant,
  layout: SidebarRowLayout,
): SidebarRowLines {
  const hides = (id: SidebarRowItemId) => layout.hidden.some((token) => token.id === id);
  if (variant === "slim" || variant === "folder") {
    const extras = (["terminals", "subagents"] as const).filter((id) => !hides(id));
    const items = variant === "slim" ? (["projectIcon", "title"] as const) : (["title"] as const);
    return { top: [...items, ...extras, "time" as const].map(itemToken), middle: [], bottom: [] };
  }
  if (variant !== "folder-multiline") return layout;
  // The folder names the project, so the branch takes its place.
  const branch = layout.hidden.filter((token) => token.id === "branch");
  const underFolder = (tokens: ReadonlyArray<SidebarRowToken>) =>
    tokens.flatMap((token) =>
      token.id === "projectIcon" ? [] : token.id === "projectName" ? branch : [token],
    );
  return {
    top: underFolder(layout.top),
    middle: underFolder(layout.middle),
    bottom: underFolder(layout.bottom),
  };
}
