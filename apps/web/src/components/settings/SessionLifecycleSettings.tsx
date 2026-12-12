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
  value,
  max,
  disabled,
  commit,
}: {
  readonly label: string;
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
      disabled={disabled}
      onValueCommitted={(next) => {
        if (next !== null && next !== value) commit(Math.round(next));
      }}
    >
      <NumberFieldGroup>
        <NumberFieldDecrement aria-label={gt`Decrease ${{ label }}`} />
        <NumberFieldInput
          aria-label={label}
          size={5}
          className="w-auto grow-0 text-right"
          onKeyDown={commitNumberFieldOnEnter}
        />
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
}: {
  environmentId: EnvironmentId;
  label: string;
}) {
  const gt = useGT();
  const [plan, setPlan] = useState<FreeMemoryPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const allowed = useAtomValue(serverEnvironment.freeMemory.permissionAtom(environmentId));
  const preview = useAtomCommand(serverEnvironment.previewFreeMemory);
  const release = useAtomCommand(serverEnvironment.freeMemory);
  const providers = useEnvironmentProviders().get(environmentId);
  if (!allowed) return null;

  const providerName = ({
    driver,
    instanceId = defaultInstanceIdForDriver(driver),
  }: FreeMemorySession) =>
    resolveProviderInstanceDisplayName(
      providers?.find((entry) => entry.instanceId === instanceId) ?? { driver, instanceId },
    );

  const showPlan = async () => {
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
      description: gt`Hibernated: ${{ sessions: hibernated.length }} · Skipped: ${{ skipped: skipped.length }} · Orphan processes stopped: ${{ stopped: stoppedOrphans }}`,
    });
  };
  const empty = !plan || (plan.sessions.length === 0 && plan.orphans.length === 0);
  return (
    <>
      <Button size="xs" variant="outline" disabled={busy} onClick={() => void showPlan()}>
        <T>
          Free memory on <Var>{label}</Var>
        </T>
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
                ? gt`No sessions or orphan processes are eligible right now.`
                : gt`These sessions will hibernate and their servers and background commands will stop. A new message resumes a session. Jobs keep running.`}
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

export function SessionLifecycleSettings() {
  const gt = useGT();
  const setting = useSearchableSetting();
  const { targets } = useSettingsScope();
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
        description={gt`Minutes to keep an idle agent running. Hibernation stops its processes, including servers. Active, pinned and waiting threads are protected.`}
        control={
          <SessionLimit
            label={gt`Idle minutes`}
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
        description={gt`Above this limit, hibernate the oldest sessions idle for at least 30 minutes. Sessions with servers or background work stay warm.`}
        control={
          <div className="flex items-center gap-2">
            {warmSessionLimit !== null ? (
              <SessionLimit
                label={gt`Warm sessions`}
                value={warmSessionLimit}
                max={64}
                disabled={!writable}
                commit={(value) => update({ sessionLifecycle: { warmSessionLimit: value } })}
              />
            ) : null}
            <Switch
              aria-label={gt`Limit warm sessions`}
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
        description={gt`Use the same 30-minute rule when the workstation runs low on memory, even without a session limit.`}
        control={
          <Switch
            aria-label={gt`Hibernate under memory pressure`}
            checked={hibernateUnderMemoryPressure}
            disabled={!writable}
            onCheckedChange={(checked) =>
              update({ sessionLifecycle: { hibernateUnderMemoryPressure: checked } })
            }
          />
        }
      />
      <SettingsRow
        {...setting("free-memory-now")}
        description={gt`Review sessions idle for at least 30 minutes and any orphan processes before stopping them. Jobs keep running.`}
        control={
          <div className="flex flex-wrap justify-end gap-2">
            {targets.map(({ environmentId, label }) => (
              <FreeMemoryButton key={environmentId} environmentId={environmentId} label={label} />
            ))}
          </div>
        }
      />
    </>
  );
}
