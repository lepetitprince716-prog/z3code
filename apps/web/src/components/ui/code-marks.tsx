import type { ReactNode } from "react";

/** Draws the `commands` a server sentence marks with backticks as code. */
export function CodeMarks({ text }: { text: string }) {
  const nodes: ReactNode[] = [];
  let end = 0;
  for (const mark of text.matchAll(/`([^`\n]+)`/g)) {
    nodes.push(
      text.slice(end, mark.index),
      <code key={mark.index} className="font-mono">
        {mark[1]}
      </code>,
    );
    end = mark.index + mark[0].length;
  }
  return [...nodes, text.slice(end)];
}
