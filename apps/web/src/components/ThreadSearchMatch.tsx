import { useGT, useMessages } from "gt-react";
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

/** The room before a match, in columns: a Chinese character takes two, a Latin letter one. */
const EXCERPT_LEAD_COLUMNS = 12;
const WIDE_CHARACTER =
  /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6\u{1f300}-\u{1faff}\u{20000}-\u{3fffd}]/u;
const words = new Intl.Segmenter(undefined, { granularity: "word" });

function columnsOf(text: string): number {
  return Array.from(text).reduce((sum, char) => sum + (WIDE_CHARACTER.test(char) ? 2 : 1), 0);
}

/** The last few words before a match, starting on a word in any script. */
export function excerptLead(before: string): string {
  if (columnsOf(before) <= EXCERPT_LEAD_COLUMNS) return before;
  let from = before.length;
  let room = EXCERPT_LEAD_COLUMNS;
  for (const { segment, index, isWordLike } of Array.from(words.segment(before)).reverse()) {
    room -= columnsOf(segment);
    if (room < 0) break;
    if (isWordLike) from = index;
  }
  return `…${before.slice(from)}`;
}

/**
 * One line cut so its first match shows at any width: the words before it give way first, then
 * the rest of the line. `label` says where the text is from, once there is room for it.
 */
export function SearchExcerpt(props: {
  label: string;
  text: string;
  ranges: ReadonlyArray<SearchRange>;
}) {
  const { label, text, ranges } = props;
  const [first] = ranges;
  if (first === undefined) return <span className="min-w-0 truncate">{text}</span>;
  const after = ranges
    .slice(1)
    .map((range) => ({ ...range, start: range.start - first.end, end: range.end - first.end }));
  return (
    <span className="@container min-w-0 flex-1 text-xs">
      <span className="flex w-full overflow-hidden whitespace-pre">
        <span className="hidden shrink-0 @xs:inline">{label} </span>
        {/* Right to left, so the ellipsis stands where the line is cut: at its start. */}
        <span dir="rtl" className="min-w-0 overflow-hidden text-ellipsis">
          <bdi>{excerptLead(text.slice(0, first.start))}</bdi>
        </span>
        <span className="shrink-0">
          <HighlightedSearchText
            text={text.slice(first.start, first.end)}
            ranges={[{ start: 0, end: first.end - first.start }]}
          />
        </span>
        <span className="min-w-0 flex-1 overflow-hidden text-ellipsis">
          <HighlightedSearchText text={text.slice(first.end)} ranges={after} />
        </span>
      </span>
    </span>
  );
}

export function ThreadSearchMatchExcerpt(props: {
  match: {
    readonly source: "user" | "assistant";
    readonly snippet: string;
    readonly query: string;
  };
}) {
  const gt = useGT();
  const text = props.match.snippet.replace(/\s+/g, " ");
  return (
    <SearchExcerpt
      label={props.match.source === "user" ? gt`You:` : gt`Agent:`}
      text={text}
      ranges={findSearchTokenRanges(text, props.match.query)}
    />
  );
}
