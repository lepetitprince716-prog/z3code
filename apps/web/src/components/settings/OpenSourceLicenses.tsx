import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { ChevronRightIcon, ExternalLinkIcon, SearchIcon } from "lucide-react";
import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import * as Cause from "effect/Cause";
import * as Schema from "effect/Schema";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { FetchHttpClient, HttpClient } from "effect/http";
import { Atom } from "effect/reactivity";
import { msg, T, useGT, useMessages, plural, part } from "gt-react";
import { useState } from "react";

import {
  decodeThirdPartyLicenseManifest,
  filterThirdPartyLicenseEntries,
  formatLicenseBundles,
  thirdPartyLicenseEntryKey,
  type ThirdPartyLicenseEntry,
} from "@t3tools/shared/thirdPartyLicenses";

import { m } from "../../i18n/messages";
import { Button } from "../ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../ui/input-group";
import { SettingsPageContainer, SettingsSection } from "./settingsLayout";
import { SettingsEmpty } from "./SettingsEmpty";

class LicenseManifestLoadError extends Schema.TaggedError<LicenseManifestLoadError>()(
  "LicenseManifestLoadError",
  { message: Schema.String },
) {}

// Not keepAlive: a failed load must not stick for the session, so each visit to the page loads
// the manifest again (a static asset the HTTP cache serves).
const licenseManifestAtom = Atom.make(
  Effect.gen(function* () {
    const response = yield* HttpClient.get(
      `${import.meta.env.BASE_URL.replace(/\/$/, "")}/third-party-licenses.json`,
    );
    if (response.status < 200 || response.status >= 300) {
      return yield* new LicenseManifestLoadError({
        message: m(
          msg`The license manifest request failed with status ${{ status: String(response.status) }}.`,
        ),
      });
    }
    const body = yield* response.json;
    return yield* Effect.try({
      try: () => decodeThirdPartyLicenseManifest(body, m),
      catch: (error) =>
        new LicenseManifestLoadError({
          message:
            error instanceof Error
              ? (thrownErrorMessage(error, m) ?? error.message)
              : m(msg("The license manifest could not load.")),
        }),
    });
  }).pipe(
    Effect.catchTags({
      HttpClientError: (error) =>
        Effect.fail(new LicenseManifestLoadError({ message: error.message })),
    }),
    Effect.timeoutOrElse({
      duration: "30 seconds",
      orElse: () =>
        Effect.fail(
          new LicenseManifestLoadError({
            message: m(msg("The license manifest took too long to load.")),
          }),
        ),
    }),
    Effect.provide(FetchHttpClient.layer),
  ),
).pipe(Atom.withLabel("settings:open-source-licenses"));

function LicenseNoticeRow({
  entry,
  open,
  onOpenChange,
}: {
  readonly entry: ThirdPartyLicenseEntry;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  return (
    <Collapsible open={open} onOpenChange={onOpenChange}>
      <article>
        <div className="flex min-h-11 items-center rounded-lg transition-colors duration-120 hover:bg-accent">
          <CollapsibleTrigger className="group flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-lg px-3 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
            <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 gap-y-0.5 [overflow-wrap:anywhere]">
              <span className="min-w-0 basis-full font-medium text-foreground sm:basis-auto">
                {entry.name}
              </span>
              {entry.version ? (
                <span className="text-xs text-muted-foreground tabular-nums">{entry.version}</span>
              ) : null}
              <span className="text-xs text-muted-foreground sm:ms-auto">
                {/^SEE LICENSE IN/i.test(entry.license) ? gt`Own license` : entry.license} ·{" "}
                {formatLicenseBundles(entry.bundles, messages)}
              </span>
            </span>
            <ChevronRightIcon
              aria-hidden
              className="size-3.5 shrink-0 text-secondary-label transition-transform duration-120 group-data-panel-open:rotate-90 motion-reduce:transition-none"
            />
          </CollapsibleTrigger>
          {entry.sourceUrl ? (
            <Button
              aria-label={gt`View project source for ${{ name: entry.name }}`}
              className="shrink-0"
              render={<a href={entry.sourceUrl} rel="noreferrer noopener" target="_blank" />}
              size="icon"
              title={gt`Project source`}
              variant="ghost-muted"
            >
              <ExternalLinkIcon aria-hidden />
            </Button>
          ) : (
            <span aria-hidden className="size-8 shrink-0" />
          )}
        </div>
        <CollapsiblePanel>
          {open ? (
            <div className="px-3 pt-1 pb-4">
              <pre className="max-w-[76ch] whitespace-pre-wrap break-words font-mono text-xs/5 text-muted-foreground select-text">
                {entry.noticeText}
              </pre>
            </div>
          ) : null}
        </CollapsiblePanel>
      </article>
    </Collapsible>
  );
}

function LicenseCount({
  filteredCount,
  totalCount,
}: {
  filteredCount: number;
  totalCount: number;
}) {
  const gt = useGT();
  return (
    <p className="whitespace-nowrap text-xs font-normal text-muted-foreground tabular-nums">
      {filteredCount === totalCount
        ? gt`${plural(
            { count: totalCount },
            {
              one: part`${{ count: totalCount }} notice`,
              other: part`${{ count: totalCount }} notices`,
            },
          )}`
        : gt`${{ filtered: String(filteredCount) }} of ${{ total: String(totalCount) }}`}
    </p>
  );
}

export function OpenSourceLicensesPanel() {
  const gt = useGT();
  const messages = useMessages();
  const result = useAtomValue(licenseManifestAtom);
  const retry = useAtomRefresh(licenseManifestAtom);
  const [query, setQuery] = useState("");
  const [openEntryKey, setOpenEntryKey] = useState<string | null>(null);
  const manifest = result._tag === "Success" ? result.value : null;
  const entries = manifest?.entries ?? [];
  const filteredEntries = filterThirdPartyLicenseEntries(entries, query, messages);
  const errorMessage =
    result._tag === "Failure" && !result.waiting
      ? Option.match(Cause.findErrorOption(result.cause), {
          onNone: () => gt`The license manifest could not load.`,
          onSome: (error) => error.message,
        })
      : null;

  return (
    <SettingsPageContainer>
      {manifest ? (
        <InputGroup>
          <InputGroupAddon>
            <SearchIcon aria-hidden />
          </InputGroupAddon>
          <InputGroupInput
            aria-label={gt`Search open-source licenses`}
            onChange={(event) => setQuery(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key !== "Escape" || query === "") return;
              event.preventDefault();
              event.stopPropagation();
              setQuery("");
            }}
            placeholder={gt`Search licenses`}
            size="sm"
            type="text"
            value={query}
          />
          <InputGroupAddon align="inline-end">
            <LicenseCount filteredCount={filteredEntries.length} totalCount={entries.length} />
          </InputGroupAddon>
        </InputGroup>
      ) : null}
      <SettingsSection title={gt`Third-party notices`} hideTitle>
        {manifest ? (
          <div className="text-sm">
            {filteredEntries.length > 0 ? (
              filteredEntries.map((entry) => {
                const entryKey = thirdPartyLicenseEntryKey(entry);
                return (
                  <LicenseNoticeRow
                    key={entryKey}
                    entry={entry}
                    open={openEntryKey === entryKey}
                    onOpenChange={(open) => setOpenEntryKey(open ? entryKey : null)}
                  />
                );
              })
            ) : (
              <SettingsEmpty title={gt`No licenses match that search.`} />
            )}
          </div>
        ) : errorMessage !== null ? (
          <SettingsEmpty title={gt`Open-source notices are unavailable`} description={errorMessage}>
            <Button type="button" size="sm" variant="outline" onClick={retry}>
              <T>Try again</T>
            </Button>
          </SettingsEmpty>
        ) : (
          <SettingsEmpty title={gt`Loading open-source notices…`} role="status" />
        )}
      </SettingsSection>
    </SettingsPageContainer>
  );
}
