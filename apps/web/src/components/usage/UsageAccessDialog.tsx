import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  type EnvironmentId,
  type ProviderDriverKind,
  type ProviderInstanceId,
  type ProviderUsageAccess,
  withProviderUsageAccess,
} from "@t3tools/contracts";
import { resolveProviderInstanceDisplayName } from "@t3tools/client-runtime/state/provider-instance-display";
import { usageAccessReadsLabel } from "@t3tools/client-runtime/state/usage-access";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { useAtomValue } from "@effect/atom-react";
import { T, useGT, useMessages } from "gt-react";
import { useState } from "react";

import { appAtomRegistry } from "~/rpc/atomRegistry";
import { environmentPresentations } from "../../state/presentation";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { Button } from "../ui/button";
import { Switch } from "../ui/switch";
import { toastManager } from "../ui/toast";

export interface UsageAccessPrompt {
  readonly environmentId: EnvironmentId;
  /** Shown only when the prompt spans environments. */
  readonly environmentLabel: string;
  readonly instanceId: ProviderInstanceId;
  readonly driver: ProviderDriverKind;
}

const promptKey = (prompt: UsageAccessPrompt) => `${prompt.environmentId}\0${prompt.instanceId}`;

/** Each environment keeps its own answer per agent; one choice here saves to every listed environment. */
function useUsageAccessChoices(prompts: readonly UsageAccessPrompt[], onAnswered: () => void) {
  const gt = useGT();
  const m = useMessages();
  const mutateProviderInstance = useAtomCommand(serverEnvironment.mutateProviderInstance, {
    reportFailure: false,
  });
  const [declined, setDeclined] = useState<ReadonlySet<string>>(() => new Set());
  const [saving, setSaving] = useState(false);

  const toggle = (prompt: UsageAccessPrompt, checked: boolean) =>
    setDeclined((current) => {
      const next = new Set(current);
      if (checked) next.delete(promptKey(prompt));
      else next.add(promptKey(prompt));
      return next;
    });

  const answer = async (allowSelected: boolean) => {
    const configs = prompts.map((prompt) =>
      appAtomRegistry.get(serverEnvironment.configValueAtom(prompt.environmentId)),
    );
    // A save rewrites the instance from its saved settings, so it waits until they have loaded.
    if (configs.some((config) => config === null)) {
      toastManager.add({ type: "error", title: gt`Couldn't save usage access` });
      return;
    }
    setSaving(true);
    const results = await Promise.all(
      prompts.map((prompt, index) => {
        const access: ProviderUsageAccess =
          allowSelected && !declined.has(promptKey(prompt)) ? "allowed" : "denied";
        const config = configs[index];
        return mutateProviderInstance({
          environmentId: prompt.environmentId,
          input: {
            patch: {},
            providerInstanceMutation: {
              operation: "upsert",
              instanceId: prompt.instanceId,
              instance: withProviderUsageAccess(
                config?.settings.providerInstances[prompt.instanceId],
                prompt.driver,
                access,
              ),
            },
          },
        });
      }),
    );
    setSaving(false);
    const failure = results.find(
      (result) => result._tag === "Failure" && !isAtomCommandInterrupted(result),
    );
    if (failure !== undefined && failure._tag === "Failure") {
      const cause = squashAtomCommandFailure(failure);
      toastManager.add({
        type: "error",
        title: gt`Couldn't save usage access`,
        description: thrownErrorMessage(cause, m) ?? undefined,
      });
      return;
    }
    onAnswered();
  };

  return {
    declined,
    toggle,
    saving,
    answer,
    noneSelected: prompts.every((prompt) => declined.has(promptKey(prompt))),
  };
}

function usePromptLabels(prompts: readonly UsageAccessPrompt[]) {
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  return prompts.map((prompt) => {
    const snapshot = presentations
      .get(prompt.environmentId)
      ?.serverConfig?.providers.find((provider) => provider.instanceId === prompt.instanceId);
    return {
      prompt,
      key: promptKey(prompt),
      accentColor: snapshot?.accentColor,
      label: resolveProviderInstanceDisplayName(
        snapshot ?? { instanceId: prompt.instanceId, driver: prompt.driver },
      ),
    };
  });
}

function UsageAccessRows({
  prompts,
  declined,
  disabled,
  onToggle,
}: {
  readonly prompts: readonly UsageAccessPrompt[];
  readonly declined: ReadonlySet<string>;
  readonly disabled: boolean;
  readonly onToggle: (prompt: UsageAccessPrompt, checked: boolean) => void;
}) {
  const m = useMessages();
  const agents = usePromptLabels(prompts);
  const environments = [...new Set(prompts.map((prompt) => prompt.environmentId))];
  return (
    <div className="flex flex-col gap-4">
      {environments.map((environmentId) => {
        const group = agents.filter((agent) => agent.prompt.environmentId === environmentId);
        return (
          <section key={environmentId} className="flex flex-col gap-2">
            {environments.length > 1 ? (
              <h3 className="px-1 text-xs font-medium text-muted-foreground">
                {group[0]?.prompt.environmentLabel}
              </h3>
            ) : null}
            <div className="rounded-xl bg-muted py-1">
              {group.map(({ prompt, key, label, accentColor }) => (
                <div key={key} className="flex min-h-11 items-center gap-3 px-4 py-2">
                  <ProviderInstanceIcon
                    driverKind={prompt.driver}
                    displayName={label}
                    accentColor={accentColor}
                  />
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="text-sm font-medium">{label}</span>
                    <span className="text-xs text-muted-foreground">
                      {usageAccessReadsLabel(m)}
                    </span>
                  </div>
                  <Switch
                    aria-label={label}
                    checked={!declined.has(key)}
                    disabled={disabled}
                    onCheckedChange={(checked) => onToggle(prompt, Boolean(checked))}
                  />
                </div>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

/** Stands in for a figure that needs the agents' own records. The other figures stay in reach. */
export function UsageAccessQuestion({
  prompts,
}: {
  readonly prompts: readonly UsageAccessPrompt[];
}) {
  const choices = useUsageAccessChoices(prompts, () => {});
  return (
    <section
      aria-labelledby="usage-access-title"
      className="mx-auto flex w-full max-w-md flex-col gap-4 py-8"
    >
      <div className="flex flex-col gap-1">
        <h2 id="usage-access-title" className="text-base font-semibold">
          <T>Show agent usage?</T>
        </h2>
        <p className="text-sm text-muted-foreground">
          <T>
            Cost and exact tokens come from the records each agent keeps on its workstation. They
            stay there; z3code only counts them.
          </T>
        </p>
      </div>
      <UsageAccessRows
        prompts={prompts}
        declined={choices.declined}
        disabled={choices.saving}
        onToggle={choices.toggle}
      />
      <div className="flex justify-end gap-2">
        <Button
          variant="outline"
          disabled={choices.saving}
          onClick={() => void choices.answer(false)}
        >
          <T>Don't allow</T>
        </Button>
        <Button
          disabled={choices.saving || choices.noneSelected}
          onClick={() => void choices.answer(true)}
        >
          <T>Allow</T>
        </Button>
      </div>
    </section>
  );
}
