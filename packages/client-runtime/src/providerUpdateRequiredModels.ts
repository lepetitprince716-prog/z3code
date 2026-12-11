import { PROVIDER_DISPLAY_NAMES, type ServerProvider } from "@t3tools/contracts";
import { compareSemverVersions } from "@t3tools/shared/semver";
import { mFallback, msg, select, part } from "gt-i18n";
import { formatConjunctionList } from "./listFormat.ts";
import type { M } from "gt-i18n";

const CLAUDE_CODE_NAME = "Claude Code";

function withV(version: string): string {
  return version.startsWith("v") ? version : `v${version}`;
}

type UpdateRequiredProvider = Pick<ServerProvider, "driver" | "updateRequiredModels">;

function matchingUpdateRequiredModels(provider: UpdateRequiredProvider, searchQuery: string) {
  const query = searchQuery.trim().toLocaleLowerCase();
  return (provider.updateRequiredModels ?? []).filter(
    (model) =>
      query.length === 0 ||
      model.name.toLocaleLowerCase().includes(query) ||
      model.slug.toLocaleLowerCase().includes(query),
  );
}

function highestMinVersion(models: ReadonlyArray<{ readonly minVersion: string }>): string {
  return models
    .map((model) => model.minVersion)
    .reduce((highest, version) =>
      compareSemverVersions(version, highest) > 0 ? version : highest,
    );
}

export function formatProviderUpdateRequiredNotice(
  provider: UpdateRequiredProvider,
  searchQuery = "",
  resolve: M = mFallback,
  locale = "en",
): string | null {
  const models = matchingUpdateRequiredModels(provider, searchQuery);
  if (models.length === 0) return null;
  const minVersion = highestMinVersion(models);
  const providerName =
    provider.driver === "claudeAgent"
      ? CLAUDE_CODE_NAME
      : (PROVIDER_DISPLAY_NAMES[provider.driver] ?? provider.driver);
  const version = withV(minVersion);
  const names = formatConjunctionList(
    models.map((model) => model.name),
    locale,
    resolve,
  );
  const runtime = provider.driver === "codex" ? "codex" : "other";
  return resolve(
    msg`${select(
      { runtime },
      {
        codex: part`Update the Codex CLI to ${{ version }} or newer to use ${{ names }}.`,
        other: part`Update ${{ providerName }} to ${{ version }} or newer to use ${{ names }}.`,
      },
    )}`,
  );
}
