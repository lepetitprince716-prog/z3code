import { useAtomValue } from "@effect/atom-react";
import {
  linkBackBlockLabel,
  linkFailureText,
  linkWithMintedCode,
} from "@t3tools/client-runtime/link-batch";
import { serverFailureText, thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { ANOTHER_ADDRESS, linkRequestFailureMessage } from "@t3tools/client-runtime/link-request";
import {
  AuthAccessWriteScope,
  AuthSettingsWriteScope,
  type AuthMcpClientAccess,
  type EnvironmentId,
  type PeerLinkSummary,
} from "@t3tools/contracts";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { peerLinkHealth, type PeerLinkHealth } from "@t3tools/client-runtime/state/peerLinks";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import { PlusIcon } from "lucide-react";
import { T, useGT, useMessages, Var, plural, part } from "gt-react";
import { type ReactNode, useId, useRef, useState } from "react";

import { requestConfirmDialog } from "~/confirmDialog";
import { useEnvironment, useEnvironments } from "~/state/environments";
import { mintPairingCodeOn } from "~/state/peerPairingCode";
import { peerLinkEnvironment, useLinkableMachines, useLinkBackOffers } from "~/state/peerLinks";
import { useEnvironmentQuery } from "~/state/query";
import { useEnvironmentScope, usePreparedConnection } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import { accessConfig } from "../auth/ConnectAgentSurface";
import { ConnectionStatusDot } from "../ConnectionStatusDot";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Switch } from "../ui/switch";
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
  DialogTrigger,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { LinkAccessPicker } from "./LinkAccessPicker";
import { LinkAddressWarning, LinkMachineSelect } from "./LinkMachineSelect";
import { LinkSeveralEnvironmentsAction } from "./LinkSeveralEnvironments";
import { InertControl, SettingsRow, SettingsSection } from "./settingsLayout";
import { SettingsEmpty } from "./SettingsEmpty";
import { SettingsFoldedText } from "./SettingsFold";
import { SettingsListRow } from "./SettingsListRow";
import { settingsScopeEnvironmentLabel } from "./settingsScopeAxis";
import { useLiveRefresh } from "../../hooks/useLiveRefresh";
import { useUpdateEnvironmentSettings } from "../../hooks/useSettings";
import { type MessageResolver, m as resolveMessage } from "../../i18n/messages";
import { useNowMinute } from "../../hooks/useNowMinute";
import { useSearchableSetting } from "./settingsSearch";

// Console log labels for the atom commands.
const UNLINK_COMMAND_LABEL = "unlink environment";
const LINK_COMMAND_LABEL = "link environment";

const failureToast = (title: string, description: string | null, fullDescription?: boolean) =>
  toastManager.add(
    stackedThreadToast({
      type: "error",
      title,
      description,
      ...(fullDescription ? { data: { fullDescription } } : {}),
    }),
  );

// A PeerLinkError is the linking server's advice, such as how to turn linking on at the peer:
// it is shown whole, since the part a user needs to act on can come last.
const linkFailureToast = (title: string, failure: unknown) =>
  failureToast(
    title,
    thrownErrorMessage(failure, resolveMessage),
    typeof failure === "object" &&
      failure !== null &&
      "_tag" in failure &&
      failure._tag === "PeerLinkError",
  );

export function WorkstationLinkSettings() {
  const { environments } = useEnvironments();
  const searchableSetting = useSearchableSetting();
  const supported = environments.filter(
    (environment) =>
      environment.connection.phase === "connected" &&
      environment.serverConfig?.environment.capabilities.peerLinks,
  );
  if (supported.length === 0) return null;
  return (
    <SettingsSection {...searchableSetting("workstation-links")}>
      {supported.map((environment) => (
        <WorkstationLinkSwitch
          key={environment.environmentId}
          environmentId={environment.environmentId}
          label={settingsScopeEnvironmentLabel(environment, environments)}
          enabled={environment.serverConfig?.settings.linkedEnvironmentsEnabled === true}
        />
      ))}
    </SettingsSection>
  );
}

/** Greys out a control that saves a workstation's settings when this client may not. */
function WorkstationSettingControl({
  environmentId,
  children,
}: {
  readonly environmentId: EnvironmentId;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  const canSave = useEnvironmentScope(environmentId, AuthSettingsWriteScope);
  const { environments } = useEnvironments();
  const environment = environments.find((item) => item.environmentId === environmentId);
  if (canSave || !environment) return children;
  return (
    <InertControl
      reason={gt`This connection lacks permission to change settings on ${{ environment: settingsScopeEnvironmentLabel(environment, environments) }}.`}
    >
      {children}
    </InertControl>
  );
}

function WorkstationLinkSwitch({
  environmentId,
  label,
  enabled,
}: {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly enabled: boolean;
}) {
  const gt = useGT();
  const settings = useEnvironment(environmentId)?.serverConfig?.settings;
  const update = useUpdateEnvironmentSettings(environmentId);
  return (
    <>
      <SettingsRow
        title={label}
        description={
          enabled
            ? gt`Sends and receives tasks over the links you create.`
            : gt`Turn on here and on the other workstation to send tasks between them.`
        }
        control={
          <WorkstationSettingControl environmentId={environmentId}>
            <Switch
              aria-label={gt`Allow links on ${{ workstation: label }}`}
              checked={enabled}
              onCheckedChange={(checked) => update({ linkedEnvironmentsEnabled: checked })}
            />
          </WorkstationSettingControl>
        }
      />
      {enabled && settings ? (
        <SettingsRow
          title={gt`Dispatch without asking from ${{ workstation: label }}`}
          description={gt`The link's access and the agent's own permission mode still limit what it can do.`}
          control={
            <WorkstationSettingControl environmentId={environmentId}>
              <Switch
                aria-label={gt`Dispatch without asking from ${{ workstation: label }}`}
                checked={settings.dispatchWithoutAsking}
                onCheckedChange={(checked) => update({ dispatchWithoutAsking: checked })}
              />
            </WorkstationSettingControl>
          }
        />
      ) : null}
    </>
  );
}

export function LinkedEnvironmentsSettings({
  environmentId,
  environmentLabel,
  isSearchTarget,
}: {
  readonly environmentId: EnvironmentId;
  readonly environmentLabel: string | null;
  readonly isSearchTarget: boolean;
}) {
  const searchableSetting = useSearchableSetting();
  const gt = useGT();
  const links = useEnvironmentQuery(
    peerLinkEnvironment.list({ environmentId, input: {} }),
    useMessages(),
  );
  // Links made outside this client bump nothing the shared list reads, so showing the panel
  // asks again. Listing probes every linked environment, too costly for a timer nobody asked for.
  // A list still loading counts as read now, so the next return to the window asks again.
  useLiveRefresh(
    () => {
      if (!links.isPending) links.refresh();
    },
    {
      key: `linked-environments:${environmentId}`,
      intervalMs: null,
      refreshOnShow: true,
    },
  );
  const canLink = useAtomValue(peerLinkEnvironment.link.permissionAtom(environmentId));
  const search = searchableSetting("linked-environments");
  // A batch needs at least two other machines this app has saved.
  const { environments } = useEnvironments();
  const otherMachines = environments.length - 1;
  const linkedMachines = (links.data?.links ?? []).map(
    (link) =>
      environments.find((item) => item.environmentId === link.environmentId) ?? {
        environmentId: link.environmentId,
        label: link.label,
        displayUrl: link.urls[0] ?? null,
      },
  );
  return (
    <SettingsSection
      {...(isSearchTarget ? { id: search.id } : {})}
      title={environmentLabel === null ? search.title : `${search.title} · ${environmentLabel}`}
      headerAction={
        canLink ? (
          <div className="flex items-center gap-2">
            {otherMachines > 1 ? (
              <LinkSeveralEnvironmentsAction environmentId={environmentId} />
            ) : null}
            <LinkEnvironmentAction environmentId={environmentId} />
          </div>
        ) : null
      }
    >
      {links.error ? (
        <SettingsEmpty title={gt`Couldn't load the links`} role="alert">
          <SettingsFoldedText summary={gt`Details`}>{links.error}</SettingsFoldedText>
        </SettingsEmpty>
      ) : !links.data ? (
        <SettingsEmpty title={gt`Loading links…`} role="status" />
      ) : links.data.links.length === 0 ? (
        <SettingsEmpty
          title={<T>No task links yet</T>}
          description={gt`Over a link, agents here can start and follow threads on another workstation.`}
        />
      ) : (
        links.data.links.map((link, index) => (
          <LinkedEnvironmentRow
            key={link.environmentId}
            environmentId={environmentId}
            link={{
              ...link,
              label: settingsScopeEnvironmentLabel(linkedMachines[index]!, [
                ...environments,
                ...linkedMachines,
              ]),
            }}
          />
        ))
      )}
    </SettingsSection>
  );
}

function LinkedEnvironmentRow({
  environmentId,
  link,
}: {
  readonly environmentId: EnvironmentId;
  readonly link: PeerLinkSummary;
}) {
  const gt = useGT();
  const m = useMessages();
  const nowMinute = useNowMinute();
  const health = peerLinkHealth(link, DateTime.makeUnsafe(nowMinute));
  const settings = useEnvironment(environmentId)?.serverConfig?.settings;
  const update = useUpdateEnvironmentSettings(environmentId);
  const automatic = settings?.dispatchWithoutAskingTo ?? [];
  const canUnlink = useAtomValue(peerLinkEnvironment.unlink.permissionAtom(environmentId));
  const { busy, forget } = useForgetPeerLink(environmentId, link);
  const status = peerLinkStatusText(health, gt, m);
  const [open, setOpen] = useState(false);
  return (
    <SettingsListRow
      icon={
        <ConnectionStatusDot
          tooltipText={status}
          dotClassName={
            health.kind === "reachable"
              ? health.expiresInDays === null
                ? "bg-success"
                : "bg-warning"
              : health.kind === "expired" || health.kind === "failing"
                ? "bg-destructive"
                : "bg-secondary-label"
          }
          pingClassName={null}
        />
      }
      title={link.label}
      subtitle={`${m(accessConfig[link.access].label)} · ${status}`}
      expanded={open}
      onOpen={() => setOpen((current) => !current)}
      detail={
        open ? (
          <div className="grid gap-3 text-xs">
            <ul className="wrap-anywhere text-muted-foreground select-text">
              {link.urls.map((url) => (
                <li key={url}>
                  {url}
                  {url.startsWith("http://") ? gt` · Unencrypted HTTP` : null}
                </li>
              ))}
            </ul>
            {link.access !== "read-only" && !settings?.dispatchWithoutAsking ? (
              <WorkstationSettingControl environmentId={environmentId}>
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={automatic.includes(link.environmentId)}
                    onCheckedChange={(checked) =>
                      update({
                        dispatchWithoutAskingTo: checked
                          ? [...automatic, link.environmentId]
                          : automatic.filter((id) => id !== link.environmentId),
                      })
                    }
                  />
                  {gt`Dispatch to ${{ workstation: link.label }} without asking`}
                </label>
              </WorkstationSettingControl>
            ) : null}
            {canUnlink ? (
              <div>
                <Button
                  size="sm"
                  variant="destructive-outline"
                  disabled={busy}
                  onClick={() => void forget()}
                >
                  {busy ? gt`Forgetting…` : gt`Forget`}
                </Button>
              </div>
            ) : null}
          </div>
        ) : null
      }
    />
  );
}

function LinkEnvironmentAction({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  return (
    <LinkEnvironmentDialog
      environmentId={environmentId}
      open={open}
      onOpenChange={setOpen}
      trigger={
        <DialogTrigger
          render={
            <Button size="sm" variant="outline">
              <PlusIcon />
              {gt({ context: "verb, links an environment" })`Link`}
            </Button>
          }
        />
      }
    />
  );
}

/** What the link dialog opens with when something other than its own button opened it. */
export interface LinkEnvironmentPrefill {
  /** The machine to link to, by environment id, or `ANOTHER_ADDRESS` with `address`. */
  readonly choice: string | null;
  readonly address?: string;
  /** With `address`: more addresses for the same machine, used while `address` is left as is. */
  readonly alternateAddresses?: ReadonlyArray<string>;
  /** With `address`: the machine that must answer there, while the address is left as is. */
  readonly expected?: { readonly environmentId: EnvironmentId; readonly label: string };
}

/**
 * The one link flow. When this client is connected to the picked machine and may create pairing
 * links there, it mints the code itself; otherwise it asks for one.
 */
export function LinkEnvironmentDialog({
  environmentId,
  open,
  onOpenChange,
  trigger = null,
  prefill,
}: {
  readonly environmentId: EnvironmentId;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly trigger?: ReactNode;
  readonly prefill?: LinkEnvironmentPrefill;
}) {
  const gt = useGT();
  const m = useMessages();
  const setOpen = onOpenChange;
  // Named in the title: from the map, nothing else on screen says which machine is linking.
  const { environments } = useEnvironments();
  const sourceEnvironment = environments.find((item) => item.environmentId === environmentId);
  const source = sourceEnvironment
    ? { label: settingsScopeEnvironmentLabel(sourceEnvironment, environments) }
    : null;
  const machines = useLinkableMachines(environmentId, open);
  // Null until the user picks; with no other machines known, only an address is left.
  const [choice, setChoice] = useState<string | null>(prefill?.choice ?? null);
  const [address, setAddress] = useState(prefill?.address ?? "");
  const [pairingCode, setPairingCode] = useState("");
  const [access, setAccess] = useState<AuthMcpClientAccess>("approval-required");
  const [busy, setBusy] = useState(false);
  // Machines whose minting already failed, so the dialog asks for a code instead.
  const [mintFailed, setMintFailed] = useState<ReadonlySet<EnvironmentId>>(new Set());
  // Enter then a click can both run before a re-render; this guard is synchronous.
  const inFlight = useRef(false);
  const formId = useId();
  const link = useAtomCommand(peerLinkEnvironment.link, { label: LINK_COMMAND_LABEL });
  const linkOnTarget = useAtomCommand(peerLinkEnvironment.link, {
    label: "link environment back",
    // The failure cause holds the request, and with it the code; keep it out of the console.
    reportFailure: false,
    reportDefect: false,
  });
  const [alsoLinkBack, setAlsoLinkBack] = useState(false);
  const selected = choice ?? (machines.length === 0 ? ANOTHER_ADDRESS : null);
  // Only for the machine the dialog opened for: another choice or address is another machine.
  const prefilledAddress =
    selected === ANOTHER_ADDRESS && address.trim() === (prefill?.address ?? "").trim();
  const prefilledExpected = prefilledAddress ? (prefill?.expected ?? null) : null;
  const machine = machines.find((candidate) => candidate.environmentId === selected) ?? null;
  const targetId = machine?.environmentId ?? null;
  const connected = usePreparedConnection(targetId);
  const mayMint = useEnvironmentScope(targetId, AuthAccessWriteScope);
  // A picked machine that left the list has no address here either.
  const needsAddress = selected !== null && (machine === null || machine.urls.length === 0);
  // This client mints a code there when it is connected with a session that may
  // create pairing links, and only for its own addresses: anything can answer
  // as that machine at one typed in, so that one gets a code the user fetched.
  const canMint =
    targetId !== null &&
    !needsAddress &&
    Option.isSome(connected) &&
    mayMint &&
    !mintFailed.has(targetId);
  const linkBack = useLinkBackOffers(environmentId, targetId === null ? [] : [targetId], open);
  const backOffer = linkBack.offerFor(targetId);
  const ready =
    selected !== null &&
    (!needsAddress || address.trim().length > 0) &&
    (canMint || pairingCode.trim().length > 0);
  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) {
      setChoice(prefill?.choice ?? null);
      setAddress(prefill?.address ?? "");
      setPairingCode("");
      setAccess("approval-required");
      setMintFailed(new Set());
      setAlsoLinkBack(false);
    }
  };
  // Settles to the code to link with, or null after reporting why there is none.
  const resolvePairingCode = async () => {
    if (!canMint || targetId === null) return pairingCode.trim();
    const minted = await mintPairingCodeOn(targetId, access);
    if (Result.isSuccess(minted)) return minted.success;
    setMintFailed((failed) => new Set(failed).add(targetId));
    failureToast(
      gt`Couldn't link the workstation`,
      linkRequestFailureMessage(minted.failure, resolveMessage),
    );
    return null;
  };
  const submit = async () => {
    const [url, ...alternateUrls] =
      machine !== null && !needsAddress
        ? machine.urls
        : prefilledAddress
          ? [address.trim(), ...(prefill?.alternateAddresses ?? [])]
          : [address.trim()];
    if (inFlight.current || !ready || url === undefined) return;
    inFlight.current = true;
    setBusy(true);
    const code = await resolvePairingCode();
    const result =
      code === null
        ? null
        : await link({
            environmentId,
            input: {
              url,
              ...(alternateUrls.length > 0 ? { alternateUrls } : {}),
              // A typed address links alone: only this app's own addresses, or the machine the
              // dialog opened for at its address, name a machine.
              ...(machine !== null && !needsAddress
                ? { expectedEnvironmentId: machine.environmentId, expectedLabel: machine.label }
                : prefilledExpected !== null
                  ? {
                      expectedEnvironmentId: prefilledExpected.environmentId,
                      expectedLabel: prefilledExpected.label,
                    }
                  : {}),
              pairingCode: code,
              access,
            },
          });
    // The link back is its own link, made on the other machine: it never undoes this one.
    const back =
      result?._tag === "Success" &&
      alsoLinkBack &&
      backOffer.kind === "offered" &&
      linkBack.source !== null &&
      targetId !== null &&
      // A typed address can answer as another machine: the picked one links back only if it did.
      result.value.environmentId === targetId
        ? await linkWithMintedCode({
            machine: linkBack.source,
            access,
            mint: mintPairingCodeOn,
            link: async (input) => {
              const reverse = await linkOnTarget({ environmentId: targetId, input });
              return reverse._tag === "Success"
                ? Result.succeed(reverse.value)
                : Result.fail(squashAtomCommandFailure(reverse));
            },
          })
        : null;
    inFlight.current = false;
    setBusy(false);
    if (result === null) return;
    if (result._tag === "Success") {
      const names = { source: source?.label ?? "", target: result.value.label };
      toastManager.add({
        type: "success",
        title:
          back?.kind === "linked"
            ? gt`Linked ${{ source: names.source }} and ${{ target: names.target }} both ways`
            : gt`Linked ${{ label: result.value.label }}`,
      });
      if (back?.kind === "failed") {
        failureToast(
          gt`Couldn't link ${{ target: names.target }} back to ${{ source: names.source }}`,
          linkFailureText(back, m),
        );
      }
      handleOpenChange(false);
    } else if (!isAtomCommandInterrupted(result)) {
      linkFailureToast(gt`Couldn't link the workstation`, squashAtomCommandFailure(result));
    }
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && busy) return;
        handleOpenChange(next);
      }}
    >
      {trigger}
      <DialogPopup className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            {source === null ? (
              <T>Link a workstation</T>
            ) : machine === null ? (
              gt`Link ${{ label: source.label }} to another workstation`
            ) : (
              gt`Link ${{ source: source.label }} to ${{ target: machine.label }}`
            )}
          </DialogTitle>
          <DialogDescription>
            <T>
              Agents here can then launch, message and wait on threads there. It appears under
              Authorized devices in that workstation&apos;s Sharing &amp; access, where it can be
              revoked.
            </T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <form
            id={formId}
            className="space-y-4"
            autoComplete="off"
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            {machines.length > 0 ? (
              <LinkMachineSelect
                machines={machines}
                value={selected}
                disabled={busy}
                onChange={(next) => {
                  // The opt-in names one machine: it does not carry over to another.
                  if (next !== selected) setAlsoLinkBack(false);
                  setChoice(next);
                }}
              />
            ) : null}
            {machine?.linked ? (
              <p className="text-xs text-muted-foreground">
                <T>Already linked. Linking again renews it with the access you pick.</T>
              </p>
            ) : null}
            {needsAddress ? (
              <label className="block space-y-1.5">
                <span className="block text-xs font-medium text-foreground">
                  <T>Address</T>
                </span>
                <Input
                  value={address}
                  onChange={(event) => {
                    setAddress(event.target.value);
                    // Machines found after typing began must not hide the address being typed.
                    if (choice === null) setChoice(ANOTHER_ADDRESS);
                  }}
                  placeholder="https://workstation.example"
                  disabled={busy}
                  autoFocus={machines.length === 0}
                  nativeInput
                  spellCheck={false}
                />
                {machine !== null ? (
                  <span className="block text-xs text-muted-foreground">
                    <T>
                      This app has no address for <Var>{machine.label}</Var> that another
                      workstation can reach. Enter its HTTP or HTTPS address.
                    </T>
                  </span>
                ) : null}
              </label>
            ) : null}
            {needsAddress && address.trim() ? <LinkAddressWarning address={address} /> : null}
            {(needsAddress ? [address.trim()] : (machine?.urls ?? [])).some((url) =>
              /^http:\/\//i.test(url),
            ) ? (
              <p className="text-xs text-muted-foreground">
                <T>
                  HTTP is not encrypted. Anyone on the network could read or change tasks and
                  results.
                </T>
              </p>
            ) : null}
            {selected === null || canMint ? null : (
              <label className="block space-y-1.5">
                <span className="block text-xs font-medium text-foreground">
                  <T>Pairing code</T>
                </span>
                <Input
                  value={pairingCode}
                  onChange={(event) => setPairingCode(event.target.value)}
                  placeholder={
                    machine === null
                      ? gt`From Sharing & access there, or z3code pair`
                      : gt`Paste the code`
                  }
                  disabled={busy}
                  autoComplete="one-time-code"
                  nativeInput
                  spellCheck={false}
                />
                {machine !== null ? (
                  <span className="block text-xs text-muted-foreground">
                    <T>
                      Create a link on <Var>{machine.label}</Var>: Settings → Sharing &amp; access →
                      Create link, then paste its code here.
                    </T>
                  </span>
                ) : null}
              </label>
            )}
            <LinkAccessPicker value={access} onChange={setAccess} disabled={busy} />
            {machine === null || source === null ? null : backOffer.kind === "offered" ? (
              <label className="flex cursor-pointer items-start gap-2.5 text-sm has-data-disabled:cursor-default">
                <Checkbox
                  checked={alsoLinkBack}
                  disabled={busy}
                  onCheckedChange={setAlsoLinkBack}
                />
                <span className="min-w-0 space-y-0.5">
                  <span className="block font-medium text-foreground">
                    {gt`Also link ${{ target: machine.label }} back to ${{ source: source.label }}`}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {gt`Agents on ${{ target: machine.label }} can then work on ${{ source: source.label }} too.`}
                  </span>
                </span>
              </label>
            ) : backOffer.kind === "blocked" ? (
              <p className="text-xs text-muted-foreground">
                {linkBackBlockLabel(
                  backOffer.reason,
                  { source: source.label, target: machine.label },
                  m,
                )}
              </p>
            ) : null}
          </form>
        </DialogPanel>
        <DialogFooter>
          <DialogClose disabled={busy} render={<Button variant="outline" type="button" />}>
            <T>Cancel</T>
          </DialogClose>
          <Button form={formId} type="submit" disabled={busy || !ready}>
            {busy ? gt`Linking…` : gt({ context: "verb, links an environment" })`Link`}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

/** What a link's health means for the user, in a sentence. */
export function peerLinkStatusText(
  health: PeerLinkHealth,
  gt: ReturnType<typeof useGT>,
  m: MessageResolver,
): string {
  return health.kind === "expired"
    ? gt`Expired. Link it again with a new pairing code.`
    : health.kind === "unreachable"
      ? health.detail === null
        ? gt`Not answering right now.`
        : serverFailureText(health.detail, m)
      : health.kind === "failing"
        ? serverFailureText(health.detail, m)
        : health.expiresInDays !== null
          ? gt`${plural(
              { days: health.expiresInDays },
              {
                one: part`Expires in ${{ days: health.expiresInDays }} day. Link it again to renew.`,
                other: part`Expires in ${{ days: health.expiresInDays }} days. Link it again to renew.`,
              },
            )}`
          : gt`Reachable`;
}

/** Forgets `link` from `environmentId` after the user confirms. */
export function useForgetPeerLink(environmentId: EnvironmentId, link: PeerLinkSummary) {
  const gt = useGT();
  const unlink = useAtomCommand(peerLinkEnvironment.unlink, { label: UNLINK_COMMAND_LABEL });
  const [busy, setBusy] = useState(false);
  const forget = async () => {
    const confirmed = await (requestConfirmDialog(
      gt`Forget ${{ label: link.label }}? Agents here stop working there, and their sign-in to ${{ label: link.label }} ends too if it answers.`,
      { variant: "destructive", confirmLabel: gt`Forget` },
    ) ?? Promise.resolve(false));
    if (!confirmed) return;
    setBusy(true);
    const result = await unlink({ environmentId, input: { environmentId: link.environmentId } });
    setBusy(false);
    if (result._tag === "Success") {
      if (result.value.removed && result.value.endedThere !== true) {
        toastManager.add({
          type: "warning",
          title: gt`${{ label: link.label }} did not answer`,
          description: gt`Revoke "z3code · …" in ${{ label: link.label }}'s Sharing & access to end its access there too.`,
        });
      }
    } else if (!isAtomCommandInterrupted(result)) {
      failureToast(
        gt`Couldn't forget the link`,
        thrownErrorMessage(squashAtomCommandFailure(result), resolveMessage),
      );
    }
  };
  return { busy, forget };
}
