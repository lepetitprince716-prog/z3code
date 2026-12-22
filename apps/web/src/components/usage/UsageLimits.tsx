import type { EnvironmentId, ServerProvider, ServerProviderUsageWindow } from "@t3tools/contracts";
import { useAtomValue } from "@effect/atom-react";
import {
  collectLimitAccounts,
  collectLimitPools,
  type LimitAccount,
  type LimitPool,
  type LimitPoolWindow,
  type LimitPresentations,
  paceOf,
  paceRemainingPercent,
  remainingPercent,
} from "@t3tools/shared/usageLimits";
import {
  collectLimitNotices,
  formatDuration,
  formatResetsIn,
  limitWindowLabel,
} from "@t3tools/shared/usageLimitsCopy";
import { useGT, useMessages } from "gt-react";
import type { ReactNode } from "react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { usePrimarySettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { environmentPresentations } from "../../state/presentation";
import { formatUpcomingTimestamp } from "../../timestampFormat";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { RedactedSensitiveText } from "../settings/RedactedSensitiveText";
import { providerClients } from "../settings/providerDriverMeta";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";

const NEARLY_SPENT = 10;
const ROWS_CLASS = "grid grid-cols-[minmax(0,auto)_minmax(3rem,1fr)_auto_auto] gap-x-3";
const ROW_CLASS = "col-span-full grid h-7 grid-cols-subgrid items-center text-xs";

function LimitCells({
  label,
  remaining,
  when,
  nested = false,
}: {
  readonly label: string;
  readonly remaining: number;
  /** What happens next, such as when the limit resets. */
  readonly when: string | null;
  readonly nested?: boolean;
}) {
  const gt = useGT();
  const nearlySpent = remaining <= NEARLY_SPENT;
  return (
    <>
      <span
        className={cn(
          "max-w-44 truncate text-left",
          nested ? "ps-3 text-secondary-label" : "text-muted-foreground",
        )}
      >
        {label}
      </span>
      <span aria-hidden className="h-1.5 overflow-hidden rounded-full bg-accent">
        <span
          className={cn("block h-full rounded-full", nearlySpent ? "bg-error" : "bg-foreground")}
          style={{ width: `${remaining}%` }}
        />
      </span>
      <span
        className={cn(
          "text-end font-medium whitespace-nowrap tabular-nums",
          nearlySpent ? "text-error-foreground" : "text-foreground",
        )}
      >
        {gt`${{ remaining }}% left`}
      </span>
      <span className="text-end whitespace-nowrap text-secondary-label tabular-nums">{when}</span>
    </>
  );
}

/** One account's limits, for the composer. */
export function LimitWindows({
  windows,
  now,
}: {
  readonly windows: ReadonlyArray<ServerProviderUsageWindow>;
  readonly now: number;
}) {
  const m = useMessages();
  return (
    <div className={ROWS_CLASS}>
      {windows.map((window) => (
        <div key={window.id} className={ROW_CLASS}>
          <LimitCells
            label={limitWindowLabel(window, m)}
            remaining={remainingPercent(window)}
            when={formatResetsIn(window, now, m)}
          />
        </div>
      ))}
    </div>
  );
}

const accountLabel = (account: LimitAccount) =>
  account.displayName ?? providerClients.get(account.driver)?.label ?? String(account.driver);

function DetailRow({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className="contents">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-foreground tabular-nums">{children}</dd>
    </div>
  );
}

/** Whose limit it is, where that account is signed in, and how its use compares with the clock. */
function LimitDetails({
  account,
  window,
  now,
}: {
  readonly account: LimitAccount;
  readonly window: ServerProviderUsageWindow;
  readonly now: number;
}) {
  const gt = useGT();
  const m = useMessages();
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const timeLeft = paceRemainingPercent(window, now);
  const pace = paceOf(window, now);
  return (
    <dl className="grid w-72 max-w-full grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-xs">
      <DetailRow label={gt({ context: "the account a usage limit belongs to" })`Account`}>
        {accountLabel(account)}
        {account.email ? (
          <RedactedSensitiveText
            value={account.email}
            ariaLabel={gt`Toggle account email visibility`}
            revealTooltip={gt`Click to reveal email`}
            hideTooltip={gt`Click to hide email`}
            className="block max-w-full truncate"
          />
        ) : null}
      </DetailRow>
      {account.plan ? (
        <DetailRow label={gt({ context: "subscription plan" })`Plan`}>{account.plan}</DetailRow>
      ) : null}
      <DetailRow label={gt`Signed in on`}>
        {account.environments.map((environment) => environment.label).join(", ")}
      </DetailRow>
      {window.resetsAt ? (
        <DetailRow label={gt({ context: "when the usage window resets" })`Resets`}>
          {formatUpcomingTimestamp(window.resetsAt, timestampFormat, now, undefined, m)}
        </DetailRow>
      ) : null}
      {timeLeft === null ? null : (
        <DetailRow label={gt({ context: "how fast a usage limit is spent" })`Pace`}>
          {pace === "ahead"
            ? gt`Ahead of pace, ${{ timeLeft }}% of the time is left`
            : pace === "under"
              ? gt`Under pace, ${{ timeLeft }}% of the time is left`
              : gt`On pace, ${{ timeLeft }}% of the time is left`}
        </DetailRow>
      )}
    </dl>
  );
}

function AccountLimit({
  account,
  window,
  label,
  nested = false,
  now,
}: {
  readonly account: LimitAccount;
  readonly window: ServerProviderUsageWindow;
  readonly label: string;
  readonly nested?: boolean;
  readonly now: number;
}) {
  const m = useMessages();
  return (
    <Popover>
      <PopoverTrigger
        openOnHover
        render={<button type="button" />}
        className={cn(
          ROW_CLASS,
          "rounded-lg px-2 outline-none transition-colors duration-120 hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-popup-open:bg-accent pointer-coarse:h-10 max-sm:h-10",
        )}
      >
        <LimitCells
          label={label}
          nested={nested}
          remaining={remainingPercent(window)}
          when={formatResetsIn(window, now, m)}
        />
      </PopoverTrigger>
      <PopoverPopup side="top" padding="compact">
        <LimitDetails account={account} window={window} now={now} />
      </PopoverPopup>
    </Popover>
  );
}

/** One account fills the row; several share it, each with a row of its own below. */
function PoolRows({ pool, now }: { readonly pool: LimitPoolWindow; readonly now: number }) {
  const gt = useGT();
  const m = useMessages();
  const [first, ...others] = pool.members;
  if (first === undefined) return null;
  const label = limitWindowLabel(first.window, m);
  if (others.length === 0) {
    return <AccountLimit account={first.account} window={first.window} label={label} now={now} />;
  }
  const refill = pool.resets.find((reset) => reset.at > now && reset.restoresPercent > 0);
  return (
    <>
      <div className={cn(ROW_CLASS, "px-2")}>
        <LimitCells
          label={label}
          remaining={pool.remainingPercent}
          when={
            refill === undefined
              ? null
              : gt`+${{ percent: refill.restoresPercent }}% in ${{ duration: formatDuration(refill.at - now, m) }}`
          }
        />
      </div>
      {pool.members.map((member) => (
        <AccountLimit
          key={member.account.key}
          account={member.account}
          window={member.window}
          label={accountLabel(member.account)}
          nested
          now={now}
        />
      ))}
    </>
  );
}

function ProviderLimits({ pool, now }: { readonly pool: LimitPool; readonly now: number }) {
  const label = providerClients.get(pool.driver)?.label ?? String(pool.driver);
  return (
    <section aria-label={label} className="flex min-w-0 flex-col gap-1">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <ProviderInstanceIcon driverKind={pool.driver} displayName={label} iconClassName="size-4" />
        {label}
      </h2>
      <div className={cn(ROWS_CLASS, "-mx-2")}>
        {pool.windows.map((window) => (
          <PoolRows key={`${window.kind}:${window.id}`} pool={window} now={now} />
        ))}
      </div>
    </section>
  );
}

const readFailed = (provider: ServerProvider) =>
  provider.usageLimits?.unavailable?.reason === "probeFailed";

/** How much is left of each subscription. Draws nothing when no agent reports a limit. */
export function UsageLimits({
  selectedEnvironmentIds,
}: {
  readonly selectedEnvironmentIds: ReadonlySet<EnvironmentId> | null;
}) {
  const m = useMessages();
  const now = Date.parse(`${useNowMinute()}:00Z`);
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const chosen = [...presentations].filter(
    ([id]) => selectedEnvironmentIds === null || selectedEnvironmentIds.has(id),
  );
  // Limits remembered for a workstation that is offline are old and no longer name their account,
  // so they would repeat an account that a connected one reports.
  const connected = chosen.filter(([, { connection }]) => connection.phase === "connected");
  const selected: LimitPresentations = new Map(connected.length > 0 ? connected : chosen);
  const pools = collectLimitPools(collectLimitAccounts(selected), now);
  const failures = collectLimitNotices(
    new Map(
      [...selected].map(([id, { entry, serverConfig }]) => [
        id,
        { entry, serverConfig: { providers: (serverConfig?.providers ?? []).filter(readFailed) } },
      ]),
    ),
    m,
  );
  if (pools.length === 0 && failures.length === 0) return null;
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-x-12 gap-y-6 md:grid-cols-2">
        {pools.map((pool) => (
          <ProviderLimits key={pool.driver} pool={pool} now={now} />
        ))}
      </div>
      {failures.map((failure) => (
        <p key={failure} className="text-xs text-secondary-label">
          {failure}
        </p>
      ))}
    </div>
  );
}
