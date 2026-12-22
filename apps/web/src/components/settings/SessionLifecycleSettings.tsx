import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { resolveProviderInstanceDisplayName } from "@t3tools/client-runtime/state/provider-instance-display";
import {
  DEFAULT_WARM_SESSION_LIMIT,
  defaultInstanceIdForDriver,
  type EnvironmentId,
  type FreeMemoryPlan,
  type FreeMemorySession,
  type ThreadId,
} from "@t3tools/contracts";
import { T, useGT, Var } from "gt-react";
import { useState } from "react";

import { useQuietThreadShell } from "../../state/entities";
import { environmentAtomList, environmentIdsKey } from "../../state/environmentAtomList";
import { useEnvironmentProviders } from "../../state/environments";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import { Button } from "../ui/button";
import {
  NumberField,
  NumberFieldDecrement,
  NumberFieldGroup,
  NumberFieldIncrement,
  NumberFieldInput,
} from "../ui/number-field";
import { Switch } from "../ui/switch";
import { toastManager } from "../ui/toast";
import { commitNumberFieldOnEnter } from "./commitNumberFieldOnEnter";
import { SettingsRow } from "./settingsLayout";
import { useSettingsScope } from "./SettingsScopeContext";
import { useSearchableSetting } from "./settingsSearch";
import {
  useScopedSettings,
  useScopedSettingsWriteAllowed,
  useUpdateScopedSettings,
} from "./useScopedSettings";

function SessionLimit({
  label,
  unit,
  value,
  max,
  disabled,
  commit,
}: {
  readonly label: string;
  readonly unit?: string;
  readonly value: number;
  readonly max: number;
  readonly disabled: boolean;
  readonly commit: (value: number) => void;
}) {
  const gt = useGT();
  return (
    <NumberField
      key={value}
      defaultValue={value}
      min={1}
      max={max}
      size="sm"
      className="w-40 min-w-0 shrink sm:w-48"
      disabled={disabled}
      onValueCommitted={(next) => {
        if (next !== null && next !== value) commit(Math.round(next));
      }}
    >
      <NumberFieldGroup>
        <NumberFieldDecrement aria-label={gt`Decrease ${{ label }}`} />
        <span className="flex min-w-0 items-center justify-center">
          <NumberFieldInput
            aria-label={label}
            className="field-sizing-content w-auto grow-0"
            onKeyDown={commitNumberFieldOnEnter}
          />
          {unit ? (
            <span
              aria-hidden="true"
              className="-ms-1 shrink-0 whitespace-nowrap pe-2 text-xs text-muted-foreground"
            >
              {unit}
            </span>
          ) : null}
        </span>
        <NumberFieldIncrement aria-label={gt`Increase ${{ label }}`} />
      </NumberFieldGroup>
    </NumberField>
  );
}

function SessionTitle({
  environmentId,
  threadId,
}: {
  environmentId: EnvironmentId;
  threadId: ThreadId;
}) {
  const thread = useQuietThreadShell(scopeThreadRef(environmentId, threadId));
  return <span className="block truncate">{thread?.title || threadId}</span>;
}

function FreeMemoryButton({
  environmentId,
  label,
  showWorkstation,
}: {
  environmentId: EnvironmentId;
  label: string;
  showWorkstation: boolean;
}) {
  const gt = useGT();
  const [plan, setPlan] = useState<FreeMemoryPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const preview = useAtomCommand(serverEnvironment.previewFreeMemory);
  const release = useAtomCommand(serverEnvironment.freeMemory);
  const providers = useEnvironmentProviders().get(environmentId);

  const providerName = ({
    driver,
    instanceId = defaultInstanceIdForDriver(driver),
  }: FreeMemorySession) =>
    resolveProviderInstanceDisplayName(
      providers?.find((entry) => entry.instanceId === instanceId) ?? { driver, instanceId },
    );

  const showPlan = async () => {
    if (busy) return;
    setBusy(true);
    const result = await preview({ environmentId, input: {} });
    setBusy(false);
    if (result._tag === "Success") setPlan(result.value);
  };
  const confirm = async () => {
    if (!plan || busy) return;
    setBusy(true);
    const result = await release({ environmentId, input: plan });
    setBusy(false);
    if (result._tag !== "Success") return;
    setPlan(null);
    const { hibernated, skipped, stoppedOrphans } = result.value;
    toastManager.add({
      type: "success",
      title: gt`Memory cleanup on ${{ label }}`,
      description: gt`Agents stopped: ${{ sessions: hibernated.length }} · Skipped: ${{ skipped: skipped.length }} · Orphan processes stopped: ${{ stopped: stoppedOrphans }}`,
    });
  };
  const empty = !plan || (plan.sessions.length === 0 && plan.orphans.length === 0);
  return (
    <>
      <Button
        size="sm"
        variant="outline"
        // Not `disabled`: that drops the focus the dialog returns here when it closes.
        aria-disabled={busy || undefined}
        aria-label={gt`Free memory on ${{ label }}`}
        onClick={() => void showPlan()}
      >
        {showWorkstation ? label : <T context="button, opens a list to confirm">Free memory…</T>}
      </Button>
      <AlertDialog
        open={plan !== null}
        onOpenChange={(open) => {
          if (!open && !busy) setPlan(null);
        }}
      >
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>
              <T>
                Free memory on <Var>{label}</Var>
              </T>
            </AlertDialogTitle>
            <AlertDialogDescription>
              {empty
                ? gt`Nothing can be stopped right now.`
                : gt`These agents stop, with their servers and background commands. A new message starts them again. Jobs keep running.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {!empty && plan ? (
            <ul className="max-h-64 space-y-3 overflow-y-auto px-6 pb-5 text-sm">
              {plan.sessions.map((session) => (
                <li key={session.providerSessionId}>
                  {session.threadIds.map((threadId) => (
                    <SessionTitle
                      key={threadId}
                      environmentId={environmentId}
                      threadId={threadId}
                    />
                  ))}
                  <div className="wrap-anywhere text-xs text-muted-foreground">
                    {providerName(session)} ·{" "}
                    {gt`Idle for ${{ minutes: Math.floor(session.idleForMs / 60000) }} min`}
                    {session.holdsWork ? gt` · Has a server or background work` : null}
                  </div>
                </li>
              ))}
              {plan.orphans.map((orphan) => (
                <li key={orphan.pid}>
                  <T>
                    Orphan process <Var>{orphan.pid}</Var>
                  </T>
                </li>
              ))}
            </ul>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="outline" disabled={busy} />}>
              {empty ? gt`Close` : gt`Cancel`}
            </AlertDialogClose>
            {empty ? null : (
              <Button disabled={busy} onClick={() => void confirm()}>
                <T>Free memory now</T>
              </Button>
            )}
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </>
  );
}

const freeMemoryPermissionsAtom = environmentAtomList(
  "web-free-memory-permissions",
  serverEnvironment.freeMemory.permissionAtom,
);

/** Waits for a workstation to come back, and is left out where this connection may not use it. */
function FreeMemoryRow() {
  const gt = useGT();
  const setting = useSearchableSetting();
  const { connectedEnvironments, targets } = useSettingsScope();
  const targetIds = targets.map(({ environmentId }) => environmentId);
  const permissions = useAtomValue(freeMemoryPermissionsAtom(environmentIdsKey(targetIds)));
  const isOffline = connectedEnvironments.length === 0;
  const usable = isOffline ? targets : targets.filter((_, index) => permissions[index]);
  if (usable.length === 0) return null;
  return (
    <SettingsRow
      serverScoped={isOffline}
      {...setting("free-memory-now")}
      description={gt`Stops agents idle for 30 minutes and leftover processes. You see the list first.`}
      control={
        <div className="flex flex-wrap justify-end gap-2">
          {usable.map(({ environmentId, label }) => (
            <FreeMemoryButton
              key={environmentId}
              environmentId={environmentId}
              label={label}
              showWorkstation={targets.length > 1}
            />
          ))}
        </div>
      }
    />
  );
}

export function SessionLifecycleSettings() {
  const gt = useGT();
  const setting = useSearchableSetting();
  const { hibernateAfterIdleMinutes, hibernateUnderMemoryPressure, warmSessionLimit } =
    useScopedSettings((settings) => settings.sessionLifecycle);
  const update = useUpdateScopedSettings();
  const writable = useScopedSettingsWriteAllowed();
  return (
    <>
      <SettingsRow
        serverScoped
        settingKeys={["sessionLifecycle"]}
        {...setting("session-hibernate")}
        description={gt`Stops an idle agent and the servers it started. Pinned threads and threads waiting for you are left alone.`}
        control={
          <SessionLimit
            label={gt`Idle minutes`}
            unit={gt({ context: "unit after a number of minutes" })`min`}
            value={hibernateAfterIdleMinutes}
            max={43200}
            disabled={!writable}
            commit={(value) => update({ sessionLifecycle: { hibernateAfterIdleMinutes: value } })}
          />
        }
      />
      <SettingsRow
        serverScoped
        settingKeys={["sessionLifecycle"]}
        {...setting("warm-session-limit")}
        description={gt`Above the limit, agents idle for 30 minutes stop, longest idle first. Agents with servers or background work keep running.`}
        control={
          <div className="flex w-40 items-center justify-end gap-2 sm:w-48">
            {warmSessionLimit !== null ? (
              <SessionLimit
                label={gt`Idle agents`}
                value={warmSessionLimit}
                max={64}
                disabled={!writable}
                commit={(value) => update({ sessionLifecycle: { warmSessionLimit: value } })}
              />
            ) : null}
            <Switch
              aria-label={gt`Limit idle agents`}
              checked={warmSessionLimit !== null}
              disabled={!writable}
              onCheckedChange={(checked) =>
                update({
                  sessionLifecycle: {
                    warmSessionLimit: checked ? DEFAULT_WARM_SESSION_LIMIT : null,
                  },
                })
              }
            />
          </div>
        }
      />
      <SettingsRow
        serverScoped
        settingKeys={["sessionLifecycle"]}
        {...setting("session-memory-pressure")}
        description={gt`Agents idle for 30 minutes stop, longest idle first. Agents with servers or background work keep running.`}
        control={
          <Switch
            aria-label={gt`Stop idle agents when memory is low`}
            checked={hibernateUnderMemoryPressure}
            disabled={!writable}
            onCheckedChange={(checked) =>
              update({ sessionLifecycle: { hibernateUnderMemoryPressure: checked } })
            }
          />
        }
      />
      <FreeMemoryRow />
    </>
  );
}
