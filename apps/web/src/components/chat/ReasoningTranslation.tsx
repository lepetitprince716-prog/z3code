import {
  AuthOrchestrationOperateScope,
  type EnvironmentId,
  settledThinkingParagraphs,
  ThinkingTranslationLanguage,
  thinkingTranslationGenerator,
  type ThreadId,
  type TranslateReasoningResult,
  type TurnItemId,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { T, useLocale } from "gt-react";
import { useState, type ReactNode } from "react";

import { useServerConfigs } from "../../state/entities";
import { useReasoningTranslation } from "../../state/queries";
import { useEnvironmentScope } from "../../state/session";
import { InlineButton } from "../ui/button";

const isTranslationLanguage = Schema.is(ThinkingTranslationLanguage);
const stopRowToggle = (event: { stopPropagation: () => void }) => event.stopPropagation();

/** A thinking block's text, translatable into the interface language when its environment offers it. */
export function ReasoningTranslation({
  environmentId,
  threadId,
  itemId,
  text,
  isStreaming,
  renderText,
}: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly itemId: TurnItemId;
  readonly text: string;
  readonly isStreaming: boolean;
  readonly renderText: (text: string, isStreaming: boolean) => ReactNode;
}) {
  const locale = useLocale();
  const settings = useServerConfigs().get(environmentId)?.settings;
  // The server refuses translation without this scope, as it does sending a message.
  const canTranslate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const language = isTranslationLanguage(locale) ? locale : null;
  const mode =
    canTranslate &&
    settings !== undefined &&
    language !== null &&
    thinkingTranslationGenerator(settings)
      ? settings.thinkingTranslation
      : "off";
  const follow = mode === "followStreaming";
  // In follow mode a block that streams on screen starts translated; any other block waits for a click.
  const [requested, setRequested] = useState<number | null>(() =>
    follow && isStreaming ? 0 : null,
  );
  const [showOriginal, setShowOriginal] = useState(false);
  const settled = mode === "off" ? 0 : settledThinkingParagraphs(text, isStreaming).length;
  const through = requested === null ? 0 : follow ? settled : requested;
  const query = useReasoningTranslation(
    language !== null && !showOriginal && through > 0
      ? { environmentId, input: { threadId, itemId, language, paragraphs: through } }
      : null,
  );
  // Keeps the last translation on screen while the next settled paragraph is on its way.
  const [kept, setKept] = useState<TranslateReasoningResult | null>(null);
  if (query.data !== null && query.data !== kept) setKept(query.data);
  if (mode === "off") return renderText(text, isStreaming);

  const translated = requested === null || showOriginal ? null : (query.data ?? kept);
  // A failure, or an answer short of what was asked because the server saw less settled text.
  const retryable =
    !query.isPending &&
    (query.error !== null || (query.data !== null && query.data.paragraphs.length < through));
  const untranslated =
    translated === null
      ? ""
      : settledThinkingParagraphs(text, false).slice(translated.paragraphs.length).join("\n\n");
  return (
    <>
      {translated === null ? (
        renderText(text, isStreaming)
      ) : (
        <>
          {renderText(translated.paragraphs.join("\n\n"), false)}
          {untranslated ? renderText(untranslated, isStreaming) : null}
        </>
      )}
      <div
        className="flex flex-wrap items-center gap-3 pt-1 text-xs"
        onClick={stopRowToggle}
        onKeyDown={stopRowToggle}
      >
        {requested === null ? (
          <InlineButton tone="muted" disabled={settled === 0} onClick={() => setRequested(settled)}>
            <T>Translate</T>
          </InlineButton>
        ) : (
          <>
            {translated !== null || showOriginal ? (
              <InlineButton tone="muted" onClick={() => setShowOriginal(!showOriginal)}>
                {showOriginal ? <T>Show translation</T> : <T>Show original</T>}
              </InlineButton>
            ) : null}
            {!follow && !showOriginal && settled > requested ? (
              <InlineButton tone="muted" onClick={() => setRequested(settled)}>
                <T>Translate new text</T>
              </InlineButton>
            ) : null}
            {query.isPending ? (
              <span className="text-muted-foreground">
                <T>Translating…</T>
              </span>
            ) : null}
            {query.error ? <span className="text-error-foreground">{query.error}</span> : null}
            {retryable ? (
              <InlineButton tone="muted" onClick={query.refresh}>
                <T>Retry</T>
              </InlineButton>
            ) : null}
          </>
        )}
      </div>
    </>
  );
}
