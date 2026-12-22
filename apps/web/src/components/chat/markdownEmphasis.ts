import type { Element, Root } from "hast";

const SCRIPT_WITHOUT_ITALIC =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

const hasScriptWithoutItalic = (node: Root | Element): boolean =>
  node.children.some((child) =>
    child.type === "text"
      ? SCRIPT_WITHOUT_ITALIC.test(child.value)
      : child.type === "element" && hasScriptWithoutItalic(child),
  );

/** Marks emphasis the browser would have to slant itself, for index.css to weigh instead. */
export function rehypeEmphasis() {
  return function mark(node: Root | Element) {
    for (const child of node.children) {
      if (child.type !== "element") continue;
      if (child.tagName === "em" && hasScriptWithoutItalic(child)) {
        child.properties.dataWeighted = "";
      }
      mark(child);
    }
  };
}
