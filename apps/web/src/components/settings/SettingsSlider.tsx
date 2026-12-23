import type { CSSProperties } from "react";

export function SettingsSlider({
  id,
  label,
  unit,
  value,
  min,
  max,
  step,
  onChange,
}: {
  readonly id: string;
  readonly label: string;
  readonly unit: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly onChange: (value: number) => void;
}) {
  const ratio = (value - min) / (max - min);
  const style = {
    "--settings-slider-progress": `${ratio * 100}%`,
    "--settings-slider-fill-offset": `${0.5 - ratio}rem`,
  } as CSSProperties;
  return (
    <div className="flex w-40 items-center gap-3 sm:w-48">
      <input
        aria-label={label}
        className="settings-slider min-w-0 flex-1"
        id={id}
        max={max}
        min={min}
        onChange={(event) => onChange(Number(event.currentTarget.value))}
        step={step}
        style={style}
        type="range"
        value={value}
      />
      <output
        className="min-w-10 shrink-0 text-end text-xs whitespace-nowrap text-muted-foreground tabular-nums"
        htmlFor={id}
      >
        {value}
        {unit}
      </output>
    </div>
  );
}
