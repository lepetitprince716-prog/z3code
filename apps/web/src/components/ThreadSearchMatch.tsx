import { T, useGT, useMessages } from "gt-react";
import { searchMatchHintLabel } from "@t3tools/shared/paletteSearchCopy";
import {
  findSearchTokenRanges,
  splitSearchText,
  type SearchMatchHint,
  type SearchRange,
} from "@t3tools/shared/paletteSearch";

/** `text` with each range in semibold foreground. */
export function HighlightedSearchText(props: { text: string; ranges: ReadonlyArray<SearchRange> }) {
  if (props.ranges.length === 0) return props.text;
  return splitSearchText(props.text, props.ranges).map((part) =>
    part.highlighted ? (
      <mark className="bg-transparent font-semibold text-foreground" key={part.start}>
        {part.text}
      </mark>
    ) : (
      part.text
    ),
  );
}

/** Why a row matched when its title does not show it: the field and its match. */
export function SearchMatchHintLine(props: { hint: SearchMatchHint }) {
  const gt = useGT();
  const messages = useMessages();
  return (
    <span>
      {gt`${{ label: searchMatchHintLabel(props.hint.field, messages) }}:`}{" "}
      <HighlightedSearchText text={props.hint.text} ranges={props.hint.ranges} />
    </span>
  );
}

/** How much of a snippet stays before its first match, so one line still shows the match. */
const EXCERPT_LEAD_CHARS = 20;
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export function leadingExcerpt(text: string, matchStart: number): string {
  if (matchStart <= EXCERPT_LEAD_CHARS) return text;
  // A cut inside a joined emoji would leave its remaining parts on show.
  const cut = matchStart - EXCERPT_LEAD_CHARS;
  const from = graphemes.segment(text).containing(cut)?.index ?? cut;
  const wordStart = text.slice(from, matchStart).search(/\s\S/);
  return `…${text.slice(from + wordStart + 1)}`;
}

export function ThreadSearchMatchExcerpt(props: {
  match: {
    readonly source: "user" | "assistant";
    readonly snippet: string;
    readonly query: string;
  };
}) {
  const { source, snippet, query } = props.match;
  const [first] = findSearchTokenRanges(snippet, query);
  const text = first ? leadingExcerpt(snippet, first.start) : snippet;
  return (
    <span className="truncate text-xs">
      <span className="max-sm:hidden">{source === "user" ? <T>You:</T> : <T>Agent:</T>} </span>
      <HighlightedSearchText text={text} ranges={findSearchTokenRanges(text, query)} />
    </span>
  );
}
