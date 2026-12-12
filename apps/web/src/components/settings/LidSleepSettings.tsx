import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { RefreshCwIcon } from "lucide-react";
import { useState } from "react";

import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { Switch } from "../ui/switch";
import { toastManager } from "../ui/toast";
import { useSettingsScope } from "./SettingsScopeContext";
import { SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

export function LidSleepSettings() {
  const { environment, scope } = useSettingsScope();
  if (
    scope.environmentIds.length !== 1 ||
    !environment?.serverConfig?.environment.capabilities.lidSleep
  ) {
    return null;
  }
  return <LidSleepRow key={environment.environmentId} environmentId={environment.environmentId} />;
}

function LidSleepRow({ environmentId }: { environmentId: EnvironmentId }) {
  const gt = useGT();
  const setting = useSearchableSetting();
  const allowed = useAtomValue(serverEnvironment.setLidSleep.permissionAtom(environmentId));
  const query = useEnvironmentQuery(serverEnvironment.lidSleep({ environmentId, input: {} }));
  const setLidSleep = useAtomCommand(serverEnvironment.setLidSleep);
  const [changing, setChanging] = useState(false);
  const state = query.data;
  const change = async (enabled: boolean) => {
    setChanging(true);
    const result = await setLidSleep({ environmentId, input: { enabled } });
    setChanging(false);
    query.refresh();
    if (result._tag === "Failure" || !result.value) {
      toastManager.add({
        type: "error",
        title: gt`macOS did not confirm the change. Check the sleep setting on this Mac.`,
      });
    }
  };
  if (!allowed) return null;
  return (
    <SettingsRow
      {...setting("lid-sleep")}
      serverScoped
      description={gt`Prevents system sleep on this Mac, even on battery and after z3code quits. Turn it off before putting the Mac in a bag.`}
      status={
        changing ? (
          <T>Approve the change in macOS…</T>
        ) : state?.enabled == null && !query.isPending ? (
          <T>Could not read the Mac’s sleep setting.</T>
        ) : state?.canChange === false ? (
          <T>Open z3code on this Mac to change it.</T>
        ) : (
          <T>Requires administrator approval on this Mac.</T>
        )
      }
      control={
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={gt`Refresh lid setting`}
            disabled={changing || query.isPending}
            onClick={() => query.refresh()}
          >
            <RefreshCwIcon />
          </Button>
          {state?.enabled != null ? (
            <Switch
              aria-label={gt`Run with the lid closed`}
              checked={state.enabled}
              disabled={changing || query.isPending || !state.canChange}
              onCheckedChange={(checked) => void change(Boolean(checked))}
            />
          ) : null}
        </div>
      }
    >
      <details className="text-muted-foreground mt-1 pb-1 text-xs">
        <summary className="cursor-pointer">
          <T>Terminal commands</T>
        </summary>
        <div className="mt-1 select-text">
          <T>On</T> · <code>sudo /usr/bin/pmset -a disablesleep 1</code>
          <br />
          <T>Off</T> · <code>sudo /usr/bin/pmset -a disablesleep 0</code>
        </div>
      </details>
    </SettingsRow>
  );
}
