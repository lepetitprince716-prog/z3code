import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  AuthInstructionsManageScope,
  AuthSettingsWriteScope,
  WORKSTATION_NOTE_MAX_BYTES,
  type ConfigInventory,
  type EnvironmentId,
  type InstructionFile,
  type InstructionLoad,
  type InstructionsOverview,
  type InstructionStyleLeak,
  type InstructionTool,
  type ProjectId,
} from "@t3tools/contracts";
import { AsyncResult, Atom } from "effect/reactivity";
import { T, Var, part, plural, useGT, useMessages } from "gt-react";
import { useContext, useRef, useState } from "react";

import { useMediaQuery } from "../../hooks/useMediaQuery";
import { useUpdateEnvironmentSettings } from "../../hooks/useSettings";
import { restoreOnEscape } from "../../lib/restoreOnEscape";
import {
  useEnvironment,
  useEnvironments,
  type EnvironmentPresentation,
} from "../../state/environments";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import {
  useEnvironmentScope,
  useEnvironmentScopeDenied,
  useEnvironmentsWithScope,
} from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { Alert, AlertDescription } from "../ui/alert";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { Spinner } from "../ui/spinner";
import { Textarea } from "../ui/textarea";
import { toastManager } from "../ui/toast";
import { SettingsEmpty } from "./SettingsEmpty";
import { SettingsFold, SettingsFoldedText } from "./SettingsFold";
import { SettingsGroup } from "./SettingsGroup";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";
import { SettingsListRow } from "./SettingsListRow";
import { SettingsLongList } from "./SettingsLongList";
import { useSearchableSetting } from "./settingsSearch";
import { useSettingsScope } from "./SettingsScopeContext";
import {
  copyState,
  formatBytes,
  inventoryRows,
  type InventoryCopy,
  lineDiff,
  misplacedStyleBlocks,
  saveTargets,
  shareCandidates,
  sharedFiles,
  toolFiles,
  toolName,
  withStyleBlock,
  type PeerRead,
  type WorkstationRead,
} from "./instructionsSettings.logic";

interface Target {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId | undefined;
}

interface Peer {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly read: WorkstationRead;
  readonly inventory: PeerRead<ConfigInventory>;
}

interface Actions {
  readonly peers: ReadonlyArray<Peer>;
  /** Nothing can be changed while the workstation is away. */
  readonly away: boolean;
  readonly edit: (file: InstructionFile, styleBlock?: boolean) => void;
  readonly share: (file: InstructionFile, tool: InstructionTool) => void;
  readonly acceptStyle: (leak: InstructionStyleLeak, accepted: boolean) => void;
  readonly update: (file: InstructionFile, peer: Peer) => void;
}

const targetInput = ({ projectId }: Target) => (projectId === undefined ? {} : { projectId });

const peerOverviewAtom = (environmentId: EnvironmentId) =>
  serverEnvironment.instructions({ environmentId, input: {} });
const inventoryAtom = (environmentId: EnvironmentId) =>
  serverEnvironment.configInventory({ environmentId, input: {} });

type PeerAccess = "read" | "offline" | "no-permission";

// Keyed by each workstation's access, so a reconnect or a new grant mounts a fresh read.
const peerReadsFamily = <A,>(
  label: string,
  query: (environmentId: EnvironmentId) => Atom.Atom<AsyncResult.AsyncResult<A, unknown>>,
) =>
  Atom.family((key: string) => {
    const peers = JSON.parse(key) as ReadonlyArray<readonly [EnvironmentId, PeerAccess]>;
    return Atom.make((get) =>
      peers.map(([environmentId, access]): PeerRead<A> => {
        if (access !== "read") return { kind: access };
        const result = get(query(environmentId));
        if (result._tag === "Success") return { kind: "ready", value: result.value };
        return { kind: result._tag === "Failure" ? "failed" : "reading" };
      }),
    ).pipe(Atom.withLabel(`web-instructions-peers-${label}:${key}`));
  });
const peerOverviewsAtom = peerReadsFamily("files", peerOverviewAtom);
const peerInventoriesAtom = peerReadsFamily("inventory", inventoryAtom);

function usePeers(current: EnvironmentId): ReadonlyArray<Peer> {
  const others = useEnvironments().environments.filter(
    (environment) => environment.environmentId !== current,
  );
  const permitted = useEnvironmentsWithScope(others, AuthInstructionsManageScope);
  const access = others.map((environment): readonly [EnvironmentId, PeerAccess] => [
    environment.environmentId,
    environment.connection.phase !== "connected"
      ? "offline"
      : permitted.has(environment.environmentId)
        ? "read"
        : "no-permission",
  ]);
  const key = JSON.stringify(access);
  const reads = useAtomValue(peerOverviewsAtom(key));
  const inventories = useAtomValue(peerInventoriesAtom(key));
  return others.map((environment, index) => ({
    environmentId: environment.environmentId,
    label: environment.label,
    read: reads[index] ?? { kind: "reading" },
    inventory: inventories[index] ?? { kind: "reading" },
  }));
}

const isAway = (environment: EnvironmentPresentation | null) =>
  environment !== null && environment.connection.phase !== "connected";

export function InstructionsSettingsPanel() {
  const { environment: connected, environments, scope } = useSettingsScope();
  const [shownId, setShownId] = useState(connected?.environmentId ?? null);
  const shown = environments.find(({ environmentId }) => environmentId === shownId) ?? null;
  // An open editor belongs to its workstation, so a break in the connection does not move the page.
  const environment = isAway(shown) ? shown : connected;
  if (environment !== null && environment.environmentId !== shownId) {
    setShownId(environment.environmentId);
  }
  if (environment === null) return <NothingRead />;
  const projectId =
    scope.kind === "checkout"
      ? scope.checkout.id
      : scope.kind === "project"
        ? scope.members.find((member) => member.environmentId === environment.environmentId)?.id
        : undefined;
  const target = { environmentId: environment.environmentId, projectId };
  return <InstructionsPage key={`${target.environmentId}:${projectId ?? ""}`} target={target} />;
}

function NothingRead() {
  return (
    <SettingsPageContainer>
      <SettingsGroup>
        <SettingsEmpty title={<T>Connect a workstation to see its instruction files.</T>} />
      </SettingsGroup>
    </SettingsPageContainer>
  );
}

function InstructionsPage({ target }: { readonly target: Target }) {
  const gt = useGT();
  if (useEnvironmentScopeDenied(target.environmentId, AuthInstructionsManageScope)) {
    return (
      <SettingsPageContainer>
        <SettingsSection id="instructions" title={gt`Instruction files`}>
          <SettingsEmpty
            title={<T>This browser may not open instruction files here</T>}
            description={
              <T>
                Open z3code on that workstation, or pair again with the Edit instruction files
                permission.
              </T>
            }
          />
        </SettingsSection>
      </SettingsPageContainer>
    );
  }
  return <InstructionsOverviewView target={target} />;
}

function WorkstationNoteRow({ environmentId }: { environmentId: EnvironmentId }) {
  const gt = useGT();
  const setting = useSearchableSetting();
  const settings = useAtomValue(serverEnvironment.settingsValueAtom(environmentId));
  const environments = useEnvironment(environmentId)?.label;
  const writable = useEnvironmentScope(environmentId, AuthSettingsWriteScope);
  const update = useUpdateEnvironmentSettings(environmentId);
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  if (settings === null) return null;
  const saved = settings.workstationNote;
  const text = draft ?? saved;
  const bytes = new TextEncoder().encode(text).byteLength;
  const tooLong = bytes > WORKSTATION_NOTE_MAX_BYTES;
  const commit = () => {
    setSaving(true);
    update(
      { workstationNote: text },
      {
        onSaved: () => {
          setSaving(false);
          setDraft(null);
        },
        onFailed: () => setSaving(false),
      },
    );
  };
  return (
    <SettingsSection id="instructions-local" title={gt`This workstation`}>
      <SettingsRow
        {...setting("workstation-note")}
        description={gt`Every new agent session on this workstation reads it.`}
        status={
          writable
            ? null
            : gt`This connection lacks permission to change settings on ${{ environments }}.`
        }
        control={
          <div className="flex items-center gap-2">
            {bytes > WORKSTATION_NOTE_MAX_BYTES * 0.8 ? (
              <span
                className={tooLong ? "text-xs text-destructive" : "text-xs text-muted-foreground"}
              >
                {gt`${{ bytes }}/${{ limit: WORKSTATION_NOTE_MAX_BYTES }} bytes`}
              </span>
            ) : null}
            {text !== saved ? (
              <Button size="sm" variant="ghost" disabled={saving} onClick={() => setDraft(null)}>
                <T>Cancel</T>
              </Button>
            ) : null}
            {text !== saved ? (
              <Button size="sm" disabled={!writable || saving || tooLong} onClick={commit}>
                <T>Save</T>
              </Button>
            ) : null}
          </div>
        }
      >
        <div className="pt-2 pb-1">
          <Textarea
            aria-label={gt`Workstation note`}
            rows={2}
            value={text}
            readOnly={!writable || saving}
            aria-invalid={tooLong}
            placeholder={gt`For example: Use this workstation for builds and browser tests.`}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) =>
              restoreOnEscape(event, text !== saved && !saving, () => setDraft(null))
            }
          />
        </div>
      </SettingsRow>
    </SettingsSection>
  );
}

function InstructionsOverviewView({ target }: { readonly target: Target }) {
  const gt = useGT();
  const registry = useContext(RegistryContext);
  const overviewAtom = serverEnvironment.instructions({
    environmentId: target.environmentId,
    input: targetInput(target),
  });
  const messages = useMessages();
  const query = useEnvironmentQuery(overviewAtom, messages);
  const shareFile = useAtomCommand(serverEnvironment.shareInstructionFile, {
    reportFailure: false,
  });
  const acceptStyle = useAtomCommand(serverEnvironment.acceptInstructionStyle, {
    reportFailure: false,
  });
  const peers = usePeers(target.environmentId);
  const away = isAway(useEnvironment(target.environmentId));
  const [editing, setEditing] = useState<{
    readonly file: InstructionFile;
    readonly styleBlock: boolean;
  } | null>(null);
  const [updating, setUpdating] = useState<{
    readonly file: InstructionFile;
    readonly peer: Peer;
  } | null>(null);
  const refreshPeers = () => {
    for (const peer of peers) {
      if (peer.read.kind === "ready" || peer.read.kind === "failed") {
        registry.refresh(peerOverviewAtom(peer.environmentId));
        registry.refresh(inventoryAtom(peer.environmentId));
      }
    }
  };

  if (query.data === null) {
    if (away) return <NothingRead />;
    return (
      <SettingsPageContainer>
        <SettingsSection id="instructions" title={gt`Instruction files`}>
          {query.error === null ? (
            <SettingsEmpty role="status" title={<T>Reading instruction files…</T>} />
          ) : (
            <SettingsEmpty title={<T>Couldn't read the instruction files</T>}>
              <SettingsFoldedText summary={gt`Details`}>{query.error}</SettingsFoldedText>
              <Button variant="outline" size="sm" onClick={() => query.refresh()}>
                <T>Try again</T>
              </Button>
            </SettingsEmpty>
          )}
        </SettingsSection>
      </SettingsPageContainer>
    );
  }

  const overview = query.data;
  const reportFailure = (title: string, failure: unknown) =>
    toastManager.add({
      type: "error",
      title,
      description: thrownErrorMessage(failure, messages) ?? gt`Check the connection and try again.`,
    });
  const actions: Actions = {
    peers,
    away,
    edit: (file, styleBlock = false) => setEditing({ file, styleBlock }),
    update: (file, peer) => setUpdating({ file, peer }),
    share: async (file, tool) => {
      const result = await shareFile({
        environmentId: target.environmentId,
        input: { ...targetInput(target), instanceId: tool.instanceId, fileId: file.id },
      });
      registry.refresh(overviewAtom);
      if (result._tag === "Success") {
        toastManager.add({
          type: "success",
          title: gt`${{ tool: tool.name }} now reads ${{ file: file.path }}`,
          description: gt`Added to ${{ target: result.value.path }}`,
        });
      } else if (!isAtomCommandInterrupted(result)) {
        reportFailure(gt`Couldn't share ${{ file: file.path }}`, squashAtomCommandFailure(result));
      }
    },
    acceptStyle: async (leak, accepted) => {
      const result = await acceptStyle({
        environmentId: target.environmentId,
        input: { ...targetInput(target), from: leak.from, hash: leak.hash, accepted },
      });
      registry.refresh(overviewAtom);
      if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
        reportFailure(gt`Couldn't update the style check`, squashAtomCommandFailure(result));
      }
    },
  };
  const shared = sharedFiles(overview);
  const unknownTools = overview.tools.filter(
    (tool) =>
      tool.style.kind === "unknown" &&
      tool.loads.length === 0 &&
      toolFiles(overview, tool).length === 0,
  );

  return (
    <SettingsPageContainer>
      <StyleCheck overview={overview} actions={actions} />
      {shared.length === 0 ? null : (
        <SettingsSection id="instructions-shared" title={gt`Read by several agents`}>
          {shared.map((file) => (
            <FileRow key={file.id} file={file} overview={overview} actions={actions} />
          ))}
        </SettingsSection>
      )}
      {overview.tools
        .filter((tool) => !unknownTools.includes(tool))
        .map((tool) => (
          <ToolSection key={tool.instanceId} tool={tool} overview={overview} actions={actions} />
        ))}
      {unknownTools.length === 0 ? null : (
        <SettingsSection id="instructions-unknown" title={gt`Other agents`}>
          <SettingsRow
            title={unknownTools.map((tool) => tool.name).join(", ")}
            description={gt`z3code does not know where they read instructions from.`}
          />
        </SettingsSection>
      )}
      <WorkstationNoteRow environmentId={target.environmentId} />
      <InventorySection environmentId={target.environmentId} peers={peers} />
      {editing === null ? null : (
        <InstructionFileEditor
          target={target}
          file={overview.files.find((file) => file.id === editing.file.id) ?? editing.file}
          styleBlock={editing.styleBlock}
          peers={peers}
          onClose={() => setEditing(null)}
          onSaved={() => {
            registry.refresh(overviewAtom);
            refreshPeers();
          }}
        />
      )}
      {updating === null ? null : (
        <UpdateCopyDialog
          target={target}
          file={updating.file}
          peer={updating.peer}
          onClose={() => setUpdating(null)}
          onUpdated={() => registry.refresh(peerOverviewAtom(updating.peer.environmentId))}
        />
      )}
    </SettingsPageContainer>
  );
}

function FileRow({
  file,
  overview,
  actions,
  styleBlock = false,
}: {
  readonly file: InstructionFile;
  readonly overview: InstructionsOverview;
  readonly actions: Actions;
  readonly styleBlock?: boolean;
}) {
  const gt = useGT();
  const readers = file.tools.map((use) => {
    const name = toolName(overview, use.instanceId);
    switch (use.via) {
      case "fallback":
        return gt`${{ name }} as a fallback`;
      case "import":
        return gt`${{ name }} through an import`;
      case "style":
        return gt`${{ name }} as its style`;
      case "direct":
        return name;
    }
  });
  const sharers = shareCandidates(overview, file);
  return (
    <SettingsRow
      title={<span className="break-all">{file.path}</span>}
      description={
        <>
          {[...readers, file.exists ? formatBytes(file.bytes ?? 0) : gt`Not created`].join(" · ")}
          {file.editable ? null : (
            <span className="block">
              <T>It lives outside its tool&apos;s folder, so edit it there.</T>
            </span>
          )}
          <Copies file={file} actions={actions} />
        </>
      }
      control={
        <span className="flex gap-2">
          {sharers.length === 0 ? null : (
            <Menu>
              <MenuTrigger disabled={actions.away} render={<Button variant="outline" size="sm" />}>
                <T>Share with</T>
              </MenuTrigger>
              <MenuPopup align="end">
                {sharers.map((tool) => (
                  <MenuItem key={tool.instanceId} onClick={() => actions.share(file, tool)}>
                    {tool.name}
                  </MenuItem>
                ))}
              </MenuPopup>
            </Menu>
          )}
          <Button
            variant="outline"
            size="sm"
            disabled={actions.away || !file.editable}
            onClick={() => actions.edit(file, styleBlock)}
          >
            {file.exists ? gt({ context: "verb, opens a file in an editor" })`Edit` : gt`Create`}
          </Button>
        </span>
      }
    />
  );
}

function Copies({ file, actions }: { readonly file: InstructionFile; readonly actions: Actions }) {
  const gt = useGT();
  if (file.scope !== "user" || actions.peers.length === 0) return null;
  // Only a copy someone can act on is worth a line.
  const outdated = actions.peers.flatMap((peer) => {
    const state = copyState(file, peer.read);
    return state.kind === "different" || state.kind === "missing" ? [{ peer, state }] : [];
  });
  if (outdated.length === 0) return null;
  return (
    <ul className="mt-1 grid gap-1">
      {outdated.map(({ peer, state }) => (
        <li key={peer.environmentId} className="flex items-center gap-2 text-xs">
          <span>
            {state.kind === "different"
              ? gt`Different on ${{ workstation: peer.label }}`
              : gt`Missing on ${{ workstation: peer.label }}`}
          </span>
          {file.exists && state.copy.editable ? (
            <Button
              variant="outline"
              size="compact"
              disabled={actions.away}
              onClick={() => actions.update(file, peer)}
            >
              {gt({ context: "verb, copies this workstation's file to another" })`Update`}
            </Button>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function InventorySection({
  environmentId,
  peers,
}: {
  readonly environmentId: EnvironmentId;
  readonly peers: ReadonlyArray<Peer>;
}) {
  const gt = useGT();
  const messages = useMessages();
  const query = useEnvironmentQuery(inventoryAtom(environmentId), messages);
  const labelOf = (id: EnvironmentId) =>
    peers.find((peer) => peer.environmentId === id)?.label ?? id;
  const stateLabel = (state: InventoryCopy) => {
    switch (state) {
      case "same":
        return gt({ context: "a file's copy on another workstation" })`same`;
      case "different":
        return gt({ context: "a file's copy on another workstation" })`different`;
      case "missing":
        return gt({ context: "a file's copy on another workstation" })`missing`;
      case "present":
        return gt`has it`;
      case "offline":
        return gt({ context: "a workstation" })`offline`;
      case "no-permission":
        return gt`no permission to read it there`;
      case "reading":
        return gt`reading…`;
      case "failed":
        return gt`couldn't read it there`;
    }
  };
  const rows =
    query.data === null
      ? []
      : inventoryRows(
          query.data,
          peers.map(({ environmentId: id, inventory }) => ({ environmentId: id, read: inventory })),
        );
  const kindLabel = (kind: (typeof rows)[number]["item"]["kind"]) =>
    kind === "skill" ? gt`Skill` : kind === "plugin" ? gt`Plugin` : gt`MCP server`;
  return (
    <SettingsSection id="instructions-inventory" title={gt`Skills, plugins and MCP servers`}>
      {query.data === null ? (
        query.error === null ? (
          <SettingsEmpty role="status" title={<T>Reading…</T>} />
        ) : (
          <SettingsEmpty title={gt`Couldn't read what is installed`}>
            <SettingsFoldedText summary={gt`Details`}>{query.error}</SettingsFoldedText>
          </SettingsEmpty>
        )
      ) : rows.length === 0 ? (
        <SettingsEmpty title={<T>No user-level skill, plugin or MCP server found</T>} />
      ) : (
        <SettingsLongList
          rows={rows.map((row) => (
            <InventoryRow
              key={row.key}
              name={row.item.name}
              summary={`${kindLabel(row.item.kind)} · ${
                row.here ? row.item.tools.join(", ") : gt`Not on this workstation`
              }`}
              location={row.item.location}
              copies={row.copies.map(
                (copy) => `${labelOf(copy.environmentId)}: ${stateLabel(copy.state)}`,
              )}
            />
          ))}
        />
      )}
    </SettingsSection>
  );
}

function InventoryRow({
  name,
  summary,
  location,
  copies,
}: {
  readonly name: string;
  readonly summary: string;
  readonly location: string;
  readonly copies: ReadonlyArray<string>;
}) {
  const [open, setOpen] = useState(false);
  return (
    <SettingsListRow
      title={name}
      subtitle={summary}
      expanded={open}
      onOpen={() => setOpen((current) => !current)}
      detail={
        open ? (
          <div className="grid gap-1 text-xs wrap-anywhere text-muted-foreground select-text">
            <span>{location}</span>
            {copies.map((copy) => (
              <span key={copy}>{copy}</span>
            ))}
          </div>
        ) : null
      }
    />
  );
}

function ToolSection({
  tool,
  overview,
  actions,
}: {
  readonly tool: InstructionTool;
  readonly overview: InstructionsOverview;
  readonly actions: Actions;
}) {
  const gt = useGT();
  const own = toolFiles(overview, tool);
  const intended = overview.leaks.find((leak) => leak.from === tool.instanceId && leak.accepted);
  const styleFileId =
    tool.style.kind === "block" || tool.style.kind === "output-style"
      ? tool.style.fileId
      : undefined;
  const styleFile = overview.files.find((file) => file.id === styleFileId);
  return (
    <SettingsSection
      id={`instructions-${tool.instanceId}`}
      title={tool.name}
      icon={
        <ProviderInstanceIcon
          driverKind={tool.driver}
          displayName={tool.name}
          iconClassName="size-4"
        />
      }
    >
      {own
        .filter((file) => tool.style.kind !== "output-style" || file.id !== styleFileId)
        .map((file) => (
          <FileRow key={file.id} file={file} overview={overview} actions={actions} />
        ))}
      <StyleRow tool={tool} styleFile={styleFile} actions={actions} />
      {intended === undefined ? null : (
        <SettingsRow
          title={<T>Style shared on purpose</T>}
          description={gt`It also reaches ${{
            others: intended.reaches.map((id) => toolName(overview, id)).join(", "),
          }}, which you accepted.`}
          control={
            <Button
              variant="outline"
              size="sm"
              disabled={actions.away}
              onClick={() => actions.acceptStyle(intended, false)}
            >
              <T>Check again</T>
            </Button>
          }
        />
      )}
      <SettingsFold
        title={<T>What it reads</T>}
        summary={gt`${plural(
          { count: tool.loads.length },
          {
            one: part`${{ count: tool.loads.length }} file`,
            other: part`${{ count: tool.loads.length }} files`,
          },
        )}, ${{ size: formatBytes(tool.totalBytes) }}`}
      >
        <SettingsRow
          title={
            tool.matchesLastSession ? (
              <T>Load order matches the last session</T>
            ) : (
              <T>Expected load order</T>
            )
          }
          description={
            tool.loads.length === 0 ? (
              tool.driver === "acpRegistry" && tool.style.kind === "unknown" ? (
                <T>z3code does not know where this agent reads instructions from.</T>
              ) : (
                <T>No instruction file yet.</T>
              )
            ) : (
              <ol className="mt-1 grid gap-0.5">
                {tool.loads.map((load) => (
                  <LoadLine key={`${load.depth}:${load.path}`} load={load} />
                ))}
              </ol>
            )
          }
        />
        {tool.lastSessionFiles === undefined ? null : (
          <SettingsRow
            title={<T>The last session used a different file list or order</T>}
            description={
              tool.lastSessionFiles.length === 0 ? (
                <T>The agent reported no instruction files for this project.</T>
              ) : (
                <ul className="mt-1 grid gap-0.5 break-all select-text">
                  {tool.lastSessionFiles.map((path) => (
                    <li key={path}>{path}</li>
                  ))}
                </ul>
              )
            }
          />
        )}
        <SettingsRow
          title={<T>Sharing</T>}
          description={
            <>
              {tool.include === "import-line" ? (
                <T>Includes another file with an @path line.</T>
              ) : tool.include === "config-entry" ? (
                <T>Includes other files through the instructions list in opencode.json.</T>
              ) : (
                <T>Cannot include another file; it reads only the files listed here.</T>
              )}
              {tool.trustedFoldersOnly === true ? (
                <span className="block">
                  <T>
                    This list assumes a trusted project. Without trust, Pi skips project prompts,
                    not context files.
                  </T>
                </span>
              ) : null}
              {tool.checkedAgainst ? (
                <span className="block">
                  <T>
                    Loading rules for <Var>{tool.checkedAgainst}</Var>.
                  </T>
                </span>
              ) : null}
            </>
          }
        />
      </SettingsFold>
    </SettingsSection>
  );
}

function LoadLine({ load }: { readonly load: InstructionLoad }) {
  const gt = useGT();
  const via =
    load.via === "fallback"
      ? gt({ context: "how a tool reaches an instruction file" })`fallback`
      : load.via === "import"
        ? gt({ context: "how a tool reaches an instruction file" })`import`
        : load.via === "style"
          ? gt({ context: "how a tool reaches an instruction file" })`style`
          : "";
  return (
    <li
      className="flex min-w-0 items-baseline gap-2 text-xs"
      style={{ paddingInlineStart: `${load.depth}rem` }}
    >
      <span className="min-w-0 break-all select-text">{load.path}</span>
      <span className="shrink-0 text-muted-foreground">
        {[via, formatBytes(load.bytes)].filter((part) => part.length > 0).join(" · ")}
      </span>
    </li>
  );
}

function StyleRow({
  tool,
  styleFile,
  actions,
}: {
  readonly tool: InstructionTool;
  readonly styleFile: InstructionFile | undefined;
  readonly actions: Actions;
}) {
  const gt = useGT();
  const style = tool.style;
  let description;
  switch (style.kind) {
    case "output-style":
      description =
        style.name === undefined ? (
          <T>No output style is set; Claude Code uses its default voice.</T>
        ) : styleFile === undefined ? (
          <T>
            Output style <Var>{style.name}</Var>, built in or not found as a file.
          </T>
        ) : (
          <T>
            Output style <Var>{style.name}</Var> in{" "}
            <code>
              <Var>{styleFile.path}</Var>
            </code>
            .
          </T>
        );
      break;
    case "block":
      description =
        styleFile?.styleBlock === true ? (
          <T>
            A marked block in{" "}
            <code>
              <Var>{styleFile.path}</Var>
            </code>
            .
          </T>
        ) : (
          <T>No style yet. Add a marked block to the tool's own user-level file.</T>
        );
      break;
    case "app-settings":
      description = <T>Kept in the tool's own settings, not in a file.</T>;
      break;
    case "unknown":
      description = <T>Unknown for this agent.</T>;
      break;
  }
  const blockMissing = style.kind === "block" && styleFile?.styleBlock !== true;
  return (
    <SettingsRow
      title={<T>Style</T>}
      description={
        <>
          {description}
          {style.kind === "output-style" && styleFile !== undefined ? (
            <Copies file={styleFile} actions={actions} />
          ) : null}
        </>
      }
      control={
        styleFile === undefined ? null : (
          <Button
            variant="outline"
            size="sm"
            disabled={actions.away || !styleFile.editable}
            onClick={() => actions.edit(styleFile, blockMissing)}
          >
            {blockMissing ? gt`Add style` : gt`Edit style`}
          </Button>
        )
      }
    />
  );
}

function StyleCheck({
  overview,
  actions,
}: {
  readonly overview: InstructionsOverview;
  readonly actions: Actions;
}) {
  const gt = useGT();
  const leaks = overview.leaks.filter((leak) => !leak.accepted);
  const misplaced = misplacedStyleBlocks(overview);
  if (leaks.length === 0 && misplaced.length === 0) return null;
  return (
    <SettingsSection id="instructions-style-check" title={gt`Style check`}>
      {leaks.map((leak) => (
        <SettingsRow
          key={leak.from}
          title={gt`${{ tool: toolName(overview, leak.from) }}'s style reaches ${{
            others: leak.reaches.map((id) => toolName(overview, id)).join(", "),
          }}`}
          description={
            <T>
              Its style text appears in a file the other tools read. Keep style in the tool's own
              style file or block.
            </T>
          }
          control={
            <Button
              variant="outline"
              size="sm"
              disabled={actions.away}
              onClick={() => actions.acceptStyle(leak, true)}
            >
              <T>This is intended</T>
            </Button>
          }
        />
      ))}
      {misplaced.map((file) => (
        <SettingsRow
          key={file.id}
          title={<span className="break-all">{file.path}</span>}
          description={<T>Holds a style block, but it is a shared or project file.</T>}
          control={
            <Button
              variant="outline"
              size="sm"
              disabled={actions.away || !file.editable}
              onClick={() => actions.edit(file)}
            >
              {gt({ context: "verb, opens a file in an editor" })`Edit`}
            </Button>
          }
        />
      ))}
    </SettingsSection>
  );
}

export function InstructionFileEditor({
  target,
  file,
  styleBlock,
  peers,
  onClose,
  onSaved,
}: {
  readonly target: Target;
  readonly file: InstructionFile;
  readonly styleBlock: boolean;
  readonly peers: ReadonlyArray<Peer>;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const registry = useContext(RegistryContext);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const alsoTo = saveTargets(file, peers);
  const labelOf = (environmentId: EnvironmentId) =>
    peers.find((peer) => peer.environmentId === environmentId)?.label ?? environmentId;
  const unreachable =
    file.scope === "user"
      ? peers.filter((peer) => peer.read.kind !== "ready").map((peer) => peer.label)
      : [];
  const differing =
    file.scope === "user"
      ? peers
          .filter((peer) => copyState(file, peer.read).kind === "different")
          .map((peer) => peer.label)
      : [];
  const environment = useEnvironment(target.environmentId);
  const away = isAway(environment);
  const [exists, setExists] = useState(file.exists);
  const fileAtom = exists
    ? serverEnvironment.instructionFile({
        environmentId: target.environmentId,
        input: { ...targetInput(target), fileId: file.id },
      })
    : null;
  const contents = useEnvironmentQuery(fileAtom, messages);
  const writeFile = useAtomCommand(serverEnvironment.writeInstructionFile, {
    reportFailure: false,
  });
  const undoFile = useAtomCommand(serverEnvironment.undoInstructionFile, { reportFailure: false });
  const [busy, setBusy] = useState(false);
  // With a value: the file changed on disk since it was read; null means it was removed.
  const [conflict, setConflict] = useState<string | null | undefined>(undefined);
  const [asksToDiscard, setAsksToDiscard] = useState(false);
  const isTouch = useMediaQuery({ pointer: "coarse" });
  const latest = !exists
    ? { content: "", hash: null }
    : contents.isPending || contents.error !== null
      ? null
      : contents.data;
  // Holds what was on disk when the file was opened. A later read must not replace the text.
  const [loaded, setLoaded] = useState(latest);
  if (loaded === null && latest !== null) setLoaded(latest);
  const initialText =
    loaded === null ? "" : styleBlock ? withStyleBlock(loaded.content) : loaded.content;

  const close = () => {
    // A text field gives back every line break as \n.
    const changed =
      textRef.current !== null && textRef.current.value !== initialText.replaceAll(/\r\n?/g, "\n");
    if (changed) setAsksToDiscard(true);
    else onClose();
  };

  const failed = (title: string, failure: unknown) =>
    toastManager.add({
      type: "error",
      title,
      description: thrownErrorMessage(failure, messages) ?? gt`Check the connection and try again.`,
    });

  const save = async (expectedHash: string | null) => {
    if (busy || loaded === null) return;
    setBusy(true);
    const content = textRef.current?.value ?? "";
    const result = await writeFile({
      environmentId: target.environmentId,
      input: { ...targetInput(target), fileId: file.id, content, expectedHash },
    });
    if (result._tag === "Success") {
      // Each copy is guarded by the hash read there; a copy that changed stays different.
      const missed = (
        await Promise.all(
          alsoTo.map(async (copy) => {
            const written = await writeFile({
              environmentId: copy.environmentId,
              input: { fileId: file.id, content, expectedHash: copy.expectedHash },
            });
            return written._tag === "Success" ? [] : [labelOf(copy.environmentId)];
          }),
        )
      ).flat();
      setBusy(false);
      if (missed.length > 0) {
        toastManager.add({
          type: "warning",
          title: gt`Saved here, not on ${{ workstations: missed.join(", ") }}`,
          description: gt`The copy there changed since it was read, or the save failed. Use Update next to the file to compare and copy it.`,
        });
      }
      onSaved();
      onClose();
      return;
    }
    setBusy(false);
    if (isAtomCommandInterrupted(result)) return;
    const failure = squashAtomCommandFailure(result);
    if (isChanged(failure)) setConflict(failure.currentHash ?? null);
    else failed(gt`Couldn't save ${{ file: file.path }}`, failure);
  };

  const undo = async () => {
    if (busy || loaded?.hash == null) return;
    setBusy(true);
    const result = await undoFile({
      environmentId: target.environmentId,
      input: { ...targetInput(target), fileId: file.id, expectedHash: loaded.hash },
    });
    setBusy(false);
    if (result._tag === "Success") {
      onSaved();
      onClose();
      return;
    }
    if (isAtomCommandInterrupted(result)) return;
    const failure = squashAtomCommandFailure(result);
    if (isChanged(failure)) setConflict(failure.currentHash ?? null);
    else failed(gt`Couldn't undo the last save`, failure);
  };

  const reload = () => {
    setExists(conflict !== null);
    setConflict(undefined);
    setLoaded(null);
    if (fileAtom !== null) registry.refresh(fileAtom);
  };

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : close())}>
      <DialogPopup
        className="sm:max-w-3xl"
        initialFocus={(openType) =>
          (openType === "touch"
            ? textRef.current?.closest<HTMLElement>('[data-slot="dialog-popup"]')
            : textRef.current) ?? true
        }
      >
        <DialogHeader>
          <DialogTitle>
            <span className="font-mono text-sm break-all">{file.path}</span>
          </DialogTitle>
        </DialogHeader>
        <DialogPanel>
          {loaded === null ? (
            contents.error === null ? (
              <span className="inline-flex items-center gap-2 text-sm text-muted-foreground">
                <Spinner size="sm" tone="muted" />
                <T>Reading…</T>
              </span>
            ) : (
              <p role="alert" className="text-sm text-destructive">
                {contents.error}
              </p>
            )
          ) : (
            <div className="grid gap-3">
              {conflict === undefined ? null : (
                <Alert variant="warning">
                  <AlertDescription>
                    <T>This file changed on disk after you opened it.</T>
                    <span className="mt-2 flex gap-2">
                      <Button size="sm" variant="outline" disabled={away} onClick={reload}>
                        <T>Load the new version</T>
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={away}
                        onClick={() => void save(conflict)}
                      >
                        <T>Overwrite it</T>
                      </Button>
                    </span>
                  </AlertDescription>
                </Alert>
              )}
              <div className="font-mono">
                <Textarea
                  key={loaded.hash ?? "new"}
                  ref={textRef}
                  autoFocus={!isTouch}
                  onFocus={() => setAsksToDiscard(false)}
                  defaultValue={initialText}
                  rows={20}
                  spellCheck={false}
                  aria-label={gt`Contents of ${{ file: file.path }}`}
                  className="[&_textarea]:max-h-[60vh]"
                />
              </div>
              {away ? (
                <p role="status" className="text-xs">
                  {gt`${{ environment: environment?.label }} is not connected. Your text stays here; save it once the workstation is back.`}
                </p>
              ) : null}
              {alsoTo.length === 0 ? null : (
                <p className="text-xs text-muted-foreground">
                  {gt`Saving also writes it to ${{
                    workstations: alsoTo.map((copy) => labelOf(copy.environmentId)).join(", "),
                  }}.`}
                </p>
              )}
              {unreachable.length === 0 ? null : (
                <p className="text-xs text-muted-foreground">
                  {gt`Not reachable now: ${{ workstations: unreachable.join(", ") }}. Update it there later.`}
                </p>
              )}
              {differing.length === 0 ? null : (
                <p className="text-xs text-muted-foreground">
                  {gt`Different on ${{ workstations: differing.join(", ") }}, so not written there. Use Update next to the file to compare first.`}
                </p>
              )}
            </div>
          )}
        </DialogPanel>
        {asksToDiscard ? (
          <DialogFooter key="discard" className="sm:items-center">
            <p role="alert" className="text-sm max-sm:order-last sm:me-auto">
              <T>Discard your changes?</T>
            </p>
            <Button variant="destructive-outline" onClick={onClose}>
              <T>Discard</T>
            </Button>
            <Button autoFocus onClick={() => textRef.current?.focus()}>
              <T>Keep editing</T>
            </Button>
          </DialogFooter>
        ) : (
          <DialogFooter>
            {file.previous ? (
              <Button
                variant="ghost"
                disabled={away || busy || loaded === null}
                onClick={() => void undo()}
              >
                <T>Undo last save</T>
              </Button>
            ) : null}
            <Button variant="outline" onClick={onClose}>
              <T>Cancel</T>
            </Button>
            <Button
              disabled={away || busy || loaded === null}
              onClick={() => void save(loaded?.hash ?? null)}
            >
              <T>Save</T>
            </Button>
          </DialogFooter>
        )}
      </DialogPopup>
    </Dialog>
  );
}

function UpdateCopyDialog({
  target,
  file,
  peer,
  onClose,
  onUpdated,
}: {
  readonly target: Target;
  readonly file: InstructionFile;
  readonly peer: Peer;
  readonly onClose: () => void;
  readonly onUpdated: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const registry = useContext(RegistryContext);
  const copy = copyState(file, peer.read);
  const copyExists = copy.kind === "different";
  const ours = useEnvironmentQuery(
    serverEnvironment.instructionFile({
      environmentId: target.environmentId,
      input: { ...targetInput(target), fileId: file.id },
    }),
    messages,
  );
  const theirsAtom = copyExists
    ? serverEnvironment.instructionFile({
        environmentId: peer.environmentId,
        input: { fileId: file.id },
      })
    : null;
  const theirs = useEnvironmentQuery(theirsAtom, messages);
  const writeFile = useAtomCommand(serverEnvironment.writeInstructionFile, {
    reportFailure: false,
  });
  const [busy, setBusy] = useState(false);
  const theirsLoaded = copyExists ? theirs.data : { content: "", hash: null };
  const error = ours.error ?? (copyExists ? theirs.error : null);

  const replace = async () => {
    if (busy || ours.data === null || theirsLoaded === null) return;
    setBusy(true);
    const result = await writeFile({
      environmentId: peer.environmentId,
      input: { fileId: file.id, content: ours.data.content, expectedHash: theirsLoaded.hash },
    });
    setBusy(false);
    if (result._tag === "Success") {
      onUpdated();
      onClose();
      return;
    }
    if (isAtomCommandInterrupted(result)) return;
    const failure = squashAtomCommandFailure(result);
    if (isChanged(failure) && theirsAtom !== null) {
      registry.refresh(theirsAtom);
      return;
    }
    toastManager.add({
      type: "error",
      title: gt`Couldn't update ${{ file: file.path }} on ${{ workstation: peer.label }}`,
      description: thrownErrorMessage(failure, messages) ?? gt`Check the connection and try again.`,
    });
  };

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogPopup className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>
            {gt`Replace ${{ file: file.path }} on ${{ workstation: peer.label }} with this workstation's version?`}
          </DialogTitle>
        </DialogHeader>
        <DialogPanel>
          {error !== null ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : ours.data === null || theirsLoaded === null ? (
            <span className="inline-flex items-center gap-2 text-sm text-muted-foreground">
              <Spinner size="sm" tone="muted" />
              <T>Reading both copies…</T>
            </span>
          ) : (
            <div className="grid gap-2">
              <p className="text-sm text-muted-foreground">
                {copyExists ? (
                  <T>
                    Lines marked − are only on <Var>{peer.label}</Var> and will be replaced; lines
                    marked + come from this workstation.
                  </T>
                ) : (
                  <T>
                    The file does not exist on <Var>{peer.label}</Var> yet; it will be created.
                  </T>
                )}
              </p>
              <DiffView lines={lineDiff(theirsLoaded.content, ours.data.content)} />
            </div>
          )}
        </DialogPanel>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            <T>Cancel</T>
          </Button>
          <Button
            disabled={busy || ours.data === null || theirsLoaded === null}
            onClick={() => void replace()}
          >
            <T>Replace</T>
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

function DiffView({ lines }: { readonly lines: ReturnType<typeof lineDiff> }) {
  return (
    <pre className="max-h-[50vh] overflow-auto rounded-md bg-muted p-2 font-mono text-xs leading-5">
      {lines.map((line) => {
        switch (line.kind) {
          case "gap":
            return (
              <div key={line.key} className="text-muted-foreground">
                ⋯
              </div>
            );
          case "removed":
            return (
              <div key={line.key} className="bg-destructive/10 text-destructive-foreground">
                − {line.text}
              </div>
            );
          case "added":
            return (
              <div key={line.key} className="bg-success/10 text-success-foreground">
                + {line.text}
              </div>
            );
          case "same":
            return (
              <div key={line.key}>
                {"  "}
                {line.text}
              </div>
            );
        }
      })}
    </pre>
  );
}

function isChanged(
  failure: unknown,
): failure is { readonly reason: "changed"; readonly currentHash?: string | null } {
  return (
    typeof failure === "object" &&
    failure !== null &&
    "_tag" in failure &&
    failure._tag === "InstructionsError" &&
    "reason" in failure &&
    failure.reason === "changed"
  );
}
