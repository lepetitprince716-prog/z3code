import { useAtomValue } from "@effect/atom-react";
import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import {
  isHandoffBrief,
  type HandoffBrief,
  type HandoffContent,
  type HandoffDecision,
  type ProjectId,
} from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { useState } from "react";

import { useEnvironmentSettings } from "../../hooks/useSettings";
import { m } from "../../i18n/messages";
import { randomUUID } from "../../lib/utils";
import { getCustomModelOptionsByInstance } from "../../modelSelection";
import { providerInstanceEntriesFor } from "../../providerInstances";
import { useProjects } from "../../state/entities";
import { useEnvironment, useEnvironmentProviders } from "../../state/environments";
import {
  closeWorkstationDialog,
  peerLinkEnvironment,
  useLinkedEnvironments,
  workstationDialogAtom,
  type WorkstationDialogRequest,
} from "../../state/peerLinks";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Textarea } from "../ui/textarea";
import { ProviderModelPicker } from "./ProviderModelPicker";
import { TraitsPicker } from "./TraitsPicker";

export function WorkstationDialogHost() {
  const request = useAtomValue(workstationDialogAtom);
  return request ? (
    <WorkstationDialog key={request.draft?.id ?? request.thread.threadId} request={request} />
  ) : null;
}

function WorkstationDialog({ request }: { readonly request: WorkstationDialogRequest }) {
  const gt = useGT();
  const { thread, draft } = request;
  const { environmentId, threadId } = thread;
  const allowed = useAtomValue(peerLinkEnvironment.decideHandoff.permissionAtom(environmentId));
  const decide = useAtomCommand(peerLinkEnvironment.decideHandoff, { reportFailure: false });
  const links = useLinkedEnvironments(environmentId, draft?.to.environmentId);
  const [cardId] = useState(() => draft?.id ?? randomUUID());
  const [target, setTarget] = useState(draft?.to);
  const first = links.keys().next().value;
  const to = target ?? (first ? { environmentId: first } : undefined);
  const [kind, setKind] = useState<HandoffContent["kind"]>(draft?.kind ?? "dispatch");
  const [brief, setBrief] = useState<HandoffBrief>(draft?.brief ?? { goal: "" });
  const [path, setPath] = useState("");
  const [repository, setRepository] = useState("");
  const [ref, setRef] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const normalizedBrief = { ...brief, goal: brief.goal.trim() };
  const valid =
    isHandoffBrief(normalizedBrief) && Boolean(repository.trim()) === Boolean(ref.trim());
  const close = () => closeWorkstationDialog(request);
  async function submit(action: HandoffDecision["action"]) {
    if (!to || pending || !allowed) return;
    setError(null);
    setPending(true);
    const pointers = [...(draft?.pointers ?? [])];
    if (path.trim()) pointers.push({ environmentId, path: path.trim() });
    const refs = [...(draft?.refs ?? [])];
    if (repository.trim() && ref.trim())
      refs.push({ repository: repository.trim(), ref: ref.trim() });
    const result = await decide({
      environmentId,
      input: {
        threadId,
        cardId,
        action,
        ...(action === "discard"
          ? {}
          : {
              content: {
                kind,
                to,
                brief: normalizedBrief,
                ...(draft?.task ? { task: draft.task } : {}),
                ...(draft?.runtimeMode ? { runtimeMode: draft.runtimeMode } : {}),
                ...(draft?.interactionMode ? { interactionMode: draft.interactionMode } : {}),
                ...(pointers.length ? { pointers } : {}),
                ...(refs.length ? { refs } : {}),
              },
            }),
      },
    });
    setPending(false);
    if (result._tag === "Failure") {
      setError(
        errorDisplayMessage(squashAtomCommandFailure(result), m) ??
          gt`Couldn't update the handoff.`,
      );
      return;
    }
    close();
  }
  const fields = [
    ["currentState", gt`Current state`],
    ["decisions", gt`Decisions`],
    ["blockers", gt`Blockers`],
    ["nextSteps", gt`Next steps`],
  ] as const;
  const stations = [...links].map(([value, label]) => ({ value, label }));
  if (to && !links.has(to.environmentId))
    stations.push({ value: to.environmentId, label: to.environmentId });
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) close();
      }}
    >
      <DialogPopup showCloseButton={!pending}>
        <DialogHeader>
          <DialogTitle>
            <T>Send to workstation</T>
          </DialogTitle>
          <DialogDescription>
            {kind === "dispatch" ? (
              <T>The result comes back to this thread. Only the brief and references travel.</T>
            ) : (
              <T>Work continues on the other workstation. No result is expected here.</T>
            )}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <div className="space-y-4">
            {!to ? (
              <p className="text-sm text-muted-foreground">
                <T>Add a task link in Settings → Workstations first.</T>
              </p>
            ) : (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="grid gap-1.5 text-xs font-medium">
                    <T>Workstation</T>
                    <Select
                      items={stations}
                      value={to.environmentId}
                      onValueChange={(value) => {
                        if (value) setTarget({ environmentId: value });
                      }}
                    >
                      <SelectTrigger aria-label={gt`Workstation`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectPopup>
                        {stations.map(({ value, label }) => (
                          <SelectItem key={value} value={value}>
                            {label}
                          </SelectItem>
                        ))}
                      </SelectPopup>
                    </Select>
                  </label>
                  <label className="grid gap-1.5 text-xs font-medium">
                    <T>When finished</T>
                    <Select
                      value={kind}
                      onValueChange={(value) => {
                        if (value) setKind(value);
                      }}
                    >
                      <SelectTrigger aria-label={gt`When finished`}>
                        <SelectValue>
                          {kind === "dispatch" ? gt`Return the result` : gt`Keep work there`}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectPopup>
                        <SelectItem value="dispatch">
                          <T>Return the result</T>
                        </SelectItem>
                        <SelectItem value="handoff">
                          <T>Keep work there</T>
                        </SelectItem>
                      </SelectPopup>
                    </Select>
                  </label>
                </div>
                <TargetFields to={to} onChange={setTarget} />
                <label className="grid gap-1.5 text-xs font-medium">
                  <T>Goal</T>
                  <Textarea
                    rows={3}
                    value={brief.goal}
                    onChange={(event) => setBrief({ ...brief, goal: event.currentTarget.value })}
                  />
                </label>
                <details
                  className="space-y-3 text-xs"
                  open={fields.some(([name]) => Boolean(draft?.brief[name])) || undefined}
                >
                  <summary className="cursor-pointer text-muted-foreground">
                    <T>Context and references</T>
                  </summary>
                  {fields.map(([name, label]) => (
                    <label key={name} className="grid gap-1.5">
                      {label}
                      <Textarea
                        rows={1}
                        size="sm"
                        value={brief[name] ?? ""}
                        onChange={(event) =>
                          setBrief({ ...brief, [name]: event.currentTarget.value })
                        }
                      />
                    </label>
                  ))}
                  <label className="grid gap-1.5">
                    <T>Path on this workstation</T>
                    <Input value={path} onChange={(event) => setPath(event.currentTarget.value)} />
                  </label>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <label className="grid gap-1.5">
                      <T>Repository</T>
                      <Input
                        value={repository}
                        onChange={(event) => setRepository(event.currentTarget.value)}
                      />
                    </label>
                    <label className="grid gap-1.5">
                      <T>Branch or commit</T>
                      <Input value={ref} onChange={(event) => setRef(event.currentTarget.value)} />
                    </label>
                  </div>
                  <p className="text-muted-foreground">
                    <T>Paths and branch names are shared as text. No files are uploaded.</T>
                  </p>
                </details>
                {normalizedBrief.goal && !isHandoffBrief(normalizedBrief) ? (
                  <p role="alert" className="text-sm text-destructive">
                    <T>Keep the goal and context within 2,048 bytes in total.</T>
                  </p>
                ) : null}
              </>
            )}
            {error ? (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : null}
          </div>
        </DialogPanel>
        <DialogFooter>
          {draft ? (
            <Button
              variant="ghost"
              disabled={!allowed || pending}
              onClick={() => void submit("discard")}
            >
              <T>Discard draft</T>
            </Button>
          ) : null}
          <Button
            variant="outline"
            disabled={!allowed || !valid || !to || pending}
            onClick={() => void submit("save")}
          >
            <T>Save draft</T>
          </Button>
          <Button
            disabled={!allowed || !valid || !to || !links.has(to.environmentId) || pending}
            onClick={() => void submit("send")}
          >
            {kind === "dispatch" ? gt`Dispatch` : gt`Hand off`}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

function TargetFields({
  to,
  onChange,
}: {
  readonly to: HandoffContent["to"];
  readonly onChange: (to: HandoffContent["to"]) => void;
}) {
  const gt = useGT();
  const { environmentId, projectId } = to;
  const projects = useProjects().filter((project) => project.environmentId === environmentId);
  const environment = useEnvironment(environmentId);
  const providers = useEnvironmentProviders().get(environmentId) ?? [];
  const settings = useEnvironmentSettings(environmentId);
  const entries = providerInstanceEntriesFor(providers, settings, projectId ?? null);
  const modelOptions = getCustomModelOptionsByInstance(
    settings,
    providers,
    to.providerInstanceId,
    to.model,
  );
  const base = { environmentId, ...(projectId ? { projectId } : {}) };
  const active = entries.find((entry) => entry.instanceId === to.providerInstanceId);
  const initial = active ?? entries.find((entry) => entry.models.length > 0);
  const projectChoices = projects.map((project) => ({ value: project.id, label: project.title }));
  return (
    <>
      <label className="grid gap-1.5 text-xs font-medium">
        <T>Project</T>
        <Select<ProjectId | "">
          value={projectId ?? ""}
          onValueChange={(value) =>
            onChange(value ? { environmentId, projectId: value } : { environmentId })
          }
        >
          <SelectTrigger aria-label={gt`Project`}>
            <SelectValue>
              {projects.find((project) => project.id === projectId)?.title ??
                projectId ??
                gt`Match by Git remote`}
            </SelectValue>
          </SelectTrigger>
          <SelectPopup>
            <SelectItem value="">
              <T>Match by Git remote</T>
            </SelectItem>
            {projectChoices.map(({ value, label }) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      </label>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs font-medium">
          <T>Model</T>
        </span>
        {initial ? (
          <ProviderModelPicker
            triggerAriaLabel={gt`Model on the target workstation`}
            environmentId={environment?.connection.phase === "connected" ? environmentId : null}
            activeInstanceId={initial.instanceId}
            model={to.model ?? initial.models[0]?.slug ?? ""}
            lockedProvider={null}
            instanceEntries={entries}
            modelOptionsByInstance={modelOptions}
            {...(!to.model ? { triggerLabel: gt`Workstation default` } : {})}
            onInstanceModelChange={(providerInstanceId, model) =>
              onChange({ ...base, providerInstanceId, model })
            }
          />
        ) : (
          <span className="text-sm text-muted-foreground">
            {to.model ?? gt`Workstation default`}
          </span>
        )}
        {active && to.model ? (
          <TraitsPicker
            provider={active.driverKind}
            models={active.models}
            model={to.model}
            modelOptions={to.options ?? []}
            allowPromptInjectedEffort={false}
            onModelOptionsChange={(options) => onChange({ ...to, options: options ?? [] })}
          />
        ) : null}
        {to.model || to.providerInstanceId ? (
          <Button variant="ghost" size="xs" onClick={() => onChange(base)}>
            <T>Use default</T>
          </Button>
        ) : null}
        {environment?.connection.phase !== "connected" ? (
          <span className="text-xs text-muted-foreground">
            <T>Offline</T>
          </span>
        ) : null}
      </div>
    </>
  );
}
