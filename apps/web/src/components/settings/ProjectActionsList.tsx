import type { ProjectScript, ResolvedKeybindingsConfig } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { shortcutLabelForCommand } from "../../keybindings";
import { commandForProjectScript } from "../../projectScripts";
import { ScriptIcon } from "../projectScriptEditor";
import { settingsItemProps } from "./settingsItemFocus";
import { SettingsListRow } from "./SettingsListRow";

export function ProjectActionsList({
  scripts,
  keybindings,
  disabled,
  onEdit,
}: {
  scripts: readonly ProjectScript[];
  keybindings: ResolvedKeybindingsConfig;
  disabled: boolean;
  onEdit: (script: ProjectScript) => void;
}) {
  const gt = useGT();
  return scripts.map((script) => {
    const shortcutLabel = shortcutLabelForCommand(keybindings, commandForProjectScript(script.id));
    const runs = [
      script.runOnWorktreeCreate ? gt`runs in new worktrees` : null,
      script.runOnSettle ? gt`runs when a thread settles` : null,
    ].filter((label) => label !== null);
    return (
      <SettingsListRow
        key={script.id}
        {...settingsItemProps(script.id)}
        icon={<ScriptIcon icon={script.icon} />}
        title={script.name}
        titleSuffix={
          runs.length > 0 ? (
            <span className="truncate text-xs text-muted-foreground">{runs.join(", ")}</span>
          ) : null
        }
        subtitle={<code className="font-mono">{script.command}</code>}
        onOpen={disabled ? undefined : () => onEdit(script)}
        openLabel={gt`Edit ${{ name: script.name }}`}
      >
        {shortcutLabel ? (
          <span className="text-xs text-muted-foreground">{shortcutLabel}</span>
        ) : null}
      </SettingsListRow>
    );
  });
}
