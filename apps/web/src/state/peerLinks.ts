import { RegistryContext, useAtomValue } from "@effect/atom-react";
import {
  linkableMachines,
  linkedEnvironmentNames,
  offersLinkedEnvironments,
} from "@t3tools/client-runtime/link-request";
import {
  linkBackOffer,
  linkWithMintedCode,
  type LinkBackOffer,
} from "@t3tools/client-runtime/link-batch";
import { runAtomCommand, squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { createPeerLinkEnvironmentAtoms } from "@t3tools/client-runtime/state/peerLinks";
import {
  AuthAccessReadScope,
  AuthAccessWriteScope,
  AuthSettingsWriteScope,
  type EnvironmentId,
  type ScopedThreadRef,
  type HandoffCard,
} from "@t3tools/contracts";

import { Atom } from "effect/reactivity";
import * as Result from "effect/Result";
import { useContext, useEffect } from "react";

import { settingsScopeEnvironmentLabel } from "../components/settings/settingsScopeAxis";
import { connectionAtomRuntime } from "../connection/runtime";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { environmentAtomList, environmentIdsKey } from "./environmentAtomList";
import { readEnvironment, useEnvironmentIdentities, useEnvironments } from "./environments";
import { mintPairingCodeOn } from "./peerPairingCode";
import { environmentPresentations } from "./presentation";
import { useEnvironmentQuery } from "./query";
import { serverEnvironment } from "./server";
import { environmentSession, readEnvironmentScope, useEnvironmentsWithScope } from "./session";
import { waitForAtomValue } from "./waitForAtomValue";

export const peerLinkEnvironment = createPeerLinkEnvironmentAtoms(connectionAtomRuntime);

export interface WorkstationDialogRequest {
  readonly thread: ScopedThreadRef;
  readonly draft?: HandoffCard;
}

export const workstationDialogAtom = Atom.make<WorkstationDialogRequest | null>(null).pipe(
  Atom.keepAlive,
);

export function canSendToWorkstation(environmentId: EnvironmentId) {
  const config = appAtomRegistry.get(serverEnvironment.configValueAtom(environmentId));
  return (
    config?.environment.capabilities.workstationHandoffs === true &&
    config.settings.linkedEnvironmentsEnabled &&
    appAtomRegistry.get(peerLinkEnvironment.decideHandoff.permissionAtom(environmentId))
  );
}

export function openWorkstationDialog(request: WorkstationDialogRequest) {
  appAtomRegistry.set(workstationDialogAtom, request);
}

export function closeWorkstationDialog(request: WorkstationDialogRequest) {
  if (appAtomRegistry.get(workstationDialogAtom) === request) {
    appAtomRegistry.set(workstationDialogAtom, null);
  }
}

/** Pairing saves the route before its session and settings arrive. Only the selected address
 * may receive the separate, one-use code for a link. */
export async function linkPairedWorkstation(
  sourceId: EnvironmentId,
  targetId: EnvironmentId,
  address: string,
) {
  if (sourceId === targetId) return false;
  const wait = { registry: appAtomRegistry, timeoutMs: 15_000 };
  const ready = await Promise.all([
    waitForAtomValue({
      ...wait,
      atom: environmentSession.sessionStateAtom(targetId),
      predicate: (session) => session._tag === "Success",
    }),
    waitForAtomValue({
      ...wait,
      atom: serverEnvironment.configValueAtom(targetId),
      predicate: (config) => config !== null,
    }),
  ]);
  if (ready.includes(false)) return false;
  const target = readEnvironment(targetId);
  if (!target) return false;
  const enable: EnvironmentId[] = [];
  for (const id of [sourceId, targetId]) {
    const config = appAtomRegistry.get(serverEnvironment.configValueAtom(id));
    if (
      !config?.environment.capabilities.peerLinks ||
      !readEnvironmentScope(id, AuthAccessWriteScope)
    )
      return false;
    if (!config.settings.linkedEnvironmentsEnabled) {
      if (!readEnvironmentScope(id, AuthSettingsWriteScope)) return false;
      enable.push(id);
    }
  }
  for (const environmentId of enable) {
    const saved = await runAtomCommand(appAtomRegistry, serverEnvironment.updateSettings, {
      environmentId,
      input: { patch: { linkedEnvironmentsEnabled: true } },
    });
    if (saved._tag !== "Success") return false;
  }
  const result = await linkWithMintedCode({
    machine: { environmentId: targetId, label: target.label, urls: [address] },
    access: "approval-required",
    mint: mintPairingCodeOn,
    link: async (input) => {
      const linked = await runAtomCommand(
        appAtomRegistry,
        peerLinkEnvironment.link,
        {
          environmentId: sourceId,
          input,
        },
        { reportFailure: false, reportDefect: false },
      );
      return linked._tag === "Success"
        ? Result.succeed(linked.value)
        : Result.fail(squashAtomCommandFailure(linked));
    },
  });
  return result.kind === "linked";
}

/** Each environment's link list as the settings list loads it, in the order of the ids. */
export const peerLinkListsAtom = environmentAtomList("peer-links:lists", (environmentId) =>
  peerLinkEnvironment.list({ environmentId, input: {} }),
);

/** Whether `environmentId` offers links, so its threads may name another machine. */
export const offersLinkedEnvironmentsAtom = Atom.family((environmentId: EnvironmentId) =>
  Atom.make((get) =>
    offersLinkedEnvironments(get(environmentPresentations.serverConfigsAtom).get(environmentId)),
  ).pipe(Atom.withLabel(`peer-links:offered:${environmentId}`)),
);

const offersNoLinksAtom = Atom.make(false).pipe(Atom.withLabel("peer-links:offered:none"));

/**
 * The machines `environmentId` links to, by name, while it offers links, and none otherwise.
 * Its agents can read threads there, and so can a client allowed to read threads on it.
 * A `wanted` machine the names lack makes them reread.
 */
export function useLinkedEnvironments(
  environmentId: EnvironmentId | null,
  wanted?: EnvironmentId,
): ReadonlyMap<EnvironmentId, string> {
  const offered = useAtomValue(
    environmentId === null ? offersNoLinksAtom : offersLinkedEnvironmentsAtom(environmentId),
  );
  const identities = useEnvironmentIdentities();
  const links = useEnvironmentQuery(
    offered && environmentId !== null
      ? peerLinkEnvironment.names({ environmentId, input: {} })
      : null,
  );
  const registry = useContext(RegistryContext);
  const queried = offered ? environmentId : null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- links made outside this client are not pushed, so meeting an unknown machine asks the server again
  useEffect(() => {
    if (queried === null || wanted === undefined) return;
    peerLinkEnvironment.refreshNamesLacking(registry, queried, [wanted]);
  }, [registry, queried, wanted]);
  return linkedEnvironmentNames({
    links: offered ? (links.data?.links ?? []) : [],
    environments: identities,
  });
}

export function usePeerLinkHosts() {
  const { environments } = useEnvironments();
  const supported = environments.filter(
    (environment) =>
      environment.connection.phase === "connected" &&
      offersLinkedEnvironments(environment.serverConfig),
  );
  const readable = useEnvironmentsWithScope(supported, AuthAccessReadScope);
  return supported.filter((environment) => readable.has(environment.environmentId));
}

/**
 * The user's other machines, for picking one to link `environmentId` to,
 * Reads that environment's
 * links only while `enabled`, since listing them asks every linked machine
 * whether it answers.
 */
export function useLinkableMachines(environmentId: EnvironmentId, enabled: boolean) {
  const { environments } = useEnvironments();
  const links = useEnvironmentQuery(
    enabled ? peerLinkEnvironment.list({ environmentId, input: {} }) : null,
  );
  const labels = new Map(
    environments.map((environment) => [
      environment.environmentId,
      settingsScopeEnvironmentLabel(environment, environments),
    ]),
  );
  return linkableMachines({
    environments,
    threadEnvironmentId: environmentId,
    links: links.data?.links ?? [],
  }).map((machine) => ({ ...machine, label: labels.get(machine.environmentId) ?? machine.label }));
}

const NOT_OFFERED: LinkBackOffer = { kind: "hidden" };

/**
 * Whether linking `sourceId` to each of `targetIds` can also link that machine back, and the
 * source as the reverse link names it. Only machines that could link back are asked for their
 * links, and only while `enabled`: listing asks every machine they link to whether it answers.
 */
export function useLinkBackOffers(
  sourceId: EnvironmentId,
  targetIds: ReadonlyArray<EnvironmentId>,
  enabled: boolean,
) {
  const { environments } = useEnvironments();
  const writable = useEnvironmentsWithScope(environments, AuthAccessWriteScope);
  const source = linkableMachines({
    environments,
    threadEnvironmentId: null,
    links: [],
  }).find((machine) => machine.environmentId === sourceId);
  const wanted = new Set(targetIds);
  const targets = environments.filter((environment) => wanted.has(environment.environmentId));
  const listed = targets
    .filter(
      (target) =>
        enabled &&
        target.connection.phase === "connected" &&
        offersLinkedEnvironments(target.serverConfig) &&
        writable.has(target.environmentId),
    )
    .map((target) => target.environmentId);
  const lists = useAtomValue(peerLinkListsAtom(environmentIdsKey(listed)));
  const offers = new Map<EnvironmentId, LinkBackOffer>();
  for (const target of targets) {
    if (source === undefined) break;
    const list = lists[listed.indexOf(target.environmentId)];
    offers.set(
      target.environmentId,
      linkBackOffer({
        source: {
          environmentId: sourceId,
          connected: source.connected,
          writable: writable.has(sourceId),
          urls: source.urls,
        },
        target: {
          connected: target.connection.phase === "connected",
          offersLinks: offersLinkedEnvironments(target.serverConfig),
          writable: writable.has(target.environmentId),
          links: list?._tag === "Success" ? list.value.links : null,
        },
      }),
    );
  }
  return {
    source: source ?? null,
    offerFor: (targetId: EnvironmentId | null): LinkBackOffer =>
      (targetId === null ? undefined : offers.get(targetId)) ?? NOT_OFFERED,
  };
}
