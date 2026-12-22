import { useGT } from "gt-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode, Ref } from "react";

import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";

export interface SettingsSelectOption<Value extends string> {
  readonly value: Value;
  readonly label: ReactNode;
  readonly icon?: LucideIcon;
  readonly description?: ReactNode;
  readonly disabled?: boolean;
}

/** A choice in a settings row. `null` shows that the selected targets hold different values. */
export function SettingsSelect<Value extends string>({
  label,
  value,
  options,
  onChange,
  disabled = false,
  triggerRef,
}: {
  readonly label: string;
  readonly value: Value | null;
  readonly options: ReadonlyArray<SettingsSelectOption<Value>>;
  readonly onChange: (value: Value) => void;
  readonly disabled?: boolean;
  readonly triggerRef?: Ref<HTMLButtonElement>;
}) {
  const gt = useGT();
  const selected = options.find((candidate) => candidate.value === value);
  const SelectedIcon = selected?.icon;
  const hasDescriptions = options.some((option) => option.description !== undefined);
  return (
    <Select
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        const option = options.find((candidate) => candidate.value === next);
        if (option) onChange(option.value);
      }}
    >
      <SelectTrigger
        {...(triggerRef ? { ref: triggerRef } : {})}
        size="sm"
        className="w-40 sm:w-48"
        aria-label={label}
      >
        {SelectedIcon ? <SelectedIcon className="size-3.5 shrink-0 text-muted-foreground" /> : null}
        <SelectValue>{value === null ? gt`Mixed` : selected?.label}</SelectValue>
      </SelectTrigger>
      <SelectPopup align="end" alignItemWithTrigger={false} matchTriggerWidth={!hasDescriptions}>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value} disabled={option.disabled ?? false}>
            {option.description === undefined ? (
              option.label
            ) : (
              <span className="block w-64 max-w-full py-0.5 text-pretty">
                <span className="flex items-center gap-1.5">
                  {option.icon ? (
                    <option.icon className="size-3.5 shrink-0 text-muted-foreground" />
                  ) : null}
                  {option.label}
                </span>
                <span className="block text-xs text-muted-foreground">{option.description}</span>
              </span>
            )}
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  );
}
