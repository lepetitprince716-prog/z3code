import { useGT } from "gt-react";
import { useRef, useState } from "react";

import { restoreOnEscape } from "../../lib/restoreOnEscape";
import {
  NumberField,
  NumberFieldDecrement,
  NumberFieldGroup,
  NumberFieldIncrement,
  NumberFieldInput,
} from "../ui/number-field";
import { commitNumberFieldOnEnter } from "./commitNumberFieldOnEnter";

/**
 * A number that saves on Enter, on a step or when focus leaves it, held to its limits. Typing alone
 * saves nothing, and Esc gives the saved number back.
 */
export function SettingsNumberField({
  label,
  decreaseLabel,
  increaseLabel,
  unit,
  value,
  min,
  max,
  disabled = false,
  className = "w-40 min-w-0 shrink sm:w-48",
  onCommit,
}: {
  readonly label: string;
  readonly decreaseLabel?: string;
  readonly increaseLabel?: string;
  readonly unit?: string | undefined;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly disabled?: boolean;
  readonly className?: string;
  readonly onCommit: (value: number) => void;
}) {
  const gt = useGT();
  const [draft, setDraft] = useState<{ readonly value: number | null } | null>(null);
  const [edited, setEdited] = useState(false);
  // NumberField keeps typed text to itself, so giving the old number back mounts a new one.
  const [restoreCount, setRestoreCount] = useState(0);
  const refocuses = useRef(false);
  return (
    <NumberField
      key={restoreCount}
      value={draft === null ? value : draft.value}
      min={min}
      max={max}
      step={1}
      size="sm"
      className={className}
      disabled={disabled}
      onValueChange={(next, { reason }) => {
        setDraft({ value: next });
        if (reason === "input-paste") setEdited(true);
      }}
      onValueCommitted={(next) => {
        setEdited(false);
        setDraft(null);
        if (next === null) return;
        const committed = Math.min(max, Math.max(min, Math.round(next)));
        if (committed !== value) onCommit(committed);
      }}
    >
      <NumberFieldGroup>
        <NumberFieldDecrement aria-label={decreaseLabel ?? gt`Decrease ${{ label }}`} />
        <span className="flex min-w-0 items-center justify-center">
          <NumberFieldInput
            ref={(node) => {
              if (!node || !refocuses.current) return;
              refocuses.current = false;
              node.focus();
              node.select();
            }}
            aria-label={label}
            className="field-sizing-content w-auto grow-0"
            onChange={() => setEdited(true)}
            onBlur={() => setEdited(false)}
            onKeyDown={(event) => {
              restoreOnEscape(event, edited, () => {
                refocuses.current = true;
                setEdited(false);
                setDraft(null);
                setRestoreCount((count) => count + 1);
              });
              commitNumberFieldOnEnter(event);
            }}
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
        <NumberFieldIncrement aria-label={increaseLabel ?? gt`Increase ${{ label }}`} />
      </NumberFieldGroup>
    </NumberField>
  );
}
