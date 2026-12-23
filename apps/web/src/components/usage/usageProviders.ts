import {
  PROVIDER_DISPLAY_NAMES,
  ProviderDriverKind,
  type ServerProvider,
  type UsageProviderKind,
} from "@t3tools/contracts";

import { providerClients } from "../settings/providerDriverMeta";

interface UsageProviderPresentation {
  readonly label: string;
  readonly driverKind: ProviderDriverKind;
}

const presentation = (driver: string): UsageProviderPresentation => {
  const driverKind = ProviderDriverKind.make(driver);
  return { label: PROVIDER_DISPLAY_NAMES[driverKind] ?? driver, driverKind };
};

export const PROVIDER_PRESENTATION = {
  codex: presentation("codex"),
  claude: presentation("claudeAgent"),
  grok: presentation("grok"),
  cursor: presentation("cursor"),
  opencode: presentation("opencode"),
  antigravity: presentation("antigravity"),
  pi: presentation("pi"),
  muse: presentation("muse"),
} satisfies Record<UsageProviderKind, UsageProviderPresentation>;

const PROVIDER_ORDER = Object.keys(PROVIDER_PRESENTATION) as UsageProviderKind[];

export const isUsageProviderKind = (key: string): key is UsageProviderKind =>
  Object.hasOwn(PROVIDER_PRESENTATION, key);

/** A row or bar segment of the page: an agent, whichever accounts and workstations it ran on. */
export interface UsageProviderRef {
  readonly key: string;
  readonly label: string;
  readonly driverKind: ProviderDriverKind;
}

export const usageProviderRef = (provider: UsageProviderKind): UsageProviderRef => ({
  key: provider,
  ...PROVIDER_PRESENTATION[provider],
});

/**
 * Accounts of one known agent count together. An instance of any other driver is an agent of its
 * own, because one ACP driver runs many different agents.
 */
export function usageProviderOfInstance(input: {
  readonly instanceId: string;
  readonly driver: ProviderDriverKind | null;
  readonly snapshot: Pick<ServerProvider, "driver" | "displayName"> | undefined;
}): UsageProviderRef {
  const driver =
    input.driver ?? input.snapshot?.driver ?? ProviderDriverKind.make(input.instanceId);
  const known = PROVIDER_ORDER.find((kind) => PROVIDER_PRESENTATION[kind].driverKind === driver);
  if (known !== undefined) return usageProviderRef(known);
  return {
    key: input.instanceId,
    label: input.snapshot?.displayName ?? providerClients.get(driver)?.label ?? input.instanceId,
    driverKind: driver,
  };
}

/** One order everywhere, so a provider keeps its place and its tone when others come and go. */
export function sortUsageProviders(
  providers: Iterable<UsageProviderRef>,
): readonly UsageProviderRef[] {
  const rank = (key: string) => {
    const index = PROVIDER_ORDER.indexOf(key as UsageProviderKind);
    return index === -1 ? PROVIDER_ORDER.length : index;
  };
  const byKey = new Map([...providers].map((provider) => [provider.key, provider]));
  return [...byKey.values()].toSorted(
    (left, right) =>
      rank(left.key) - rank(right.key) ||
      left.label.localeCompare(right.label) ||
      left.key.localeCompare(right.key),
  );
}

const LIGHTEST_INK = 50;

/**
 * Providers are told apart by even lightness steps of ink. Eight steps still differ by 0.05 in
 * OKLab lightness, and the lightest keeps 3:1 against the canvas in every bundled theme.
 */
export function usageProviderTones(
  providers: readonly UsageProviderRef[],
): ReadonlyMap<string, string> {
  const step = providers.length < 2 ? 0 : (100 - LIGHTEST_INK) / (providers.length - 1);
  return new Map(
    providers.map((provider, index) => [
      provider.key,
      `color-mix(in oklab, var(--contrast-foreground) ${100 - index * step}%, var(--background))`,
    ]),
  );
}
