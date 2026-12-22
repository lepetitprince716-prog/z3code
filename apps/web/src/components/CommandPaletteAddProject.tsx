import { type ReactNode } from "react";
import { useGT } from "gt-react";

import { Button } from "./ui/button";
import { Kbd, KbdGroup } from "./ui/kbd";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";

/** The input's trailing submit button for the add-project and new-project flows. */
export function CommandPaletteSubmitButton(props: {
  readonly id: string;
  readonly label: ReactNode;
  readonly shortcutLabel: string;
  readonly ariaLabel: string;
  readonly tooltip: ReactNode;
  readonly disabled: boolean;
  readonly onSubmit: () => void;
}) {
  return (
    <SharedTooltipTrigger
      render={
        <Button
          id={props.id}
          variant="outline"
          size="sm"
          aria-label={props.ariaLabel}
          disabled={props.disabled}
          onMouseDown={(event) => {
            event.preventDefault();
          }}
          onClick={props.onSubmit}
        />
      }
      label={props.tooltip}
    >
      <span>{props.label}</span>
      <KbdGroup className="pointer-events-none -me-0.5 pointer-coarse:hidden">
        <Kbd>{props.shortcutLabel}</Kbd>
      </KbdGroup>
    </SharedTooltipTrigger>
  );
}

export function NewProjectSummary(props: {
  readonly name: string;
  readonly pathPreview: string;
  readonly projectsRoot: string | null;
  readonly environmentLabel: string | null;
}) {
  const gt = useGT();
  const environment = props.environmentLabel;
  const root = String(props.projectsRoot);
  return (
    <p className="px-4 pt-1 pb-2 text-muted-foreground text-sm wrap-anywhere">
      {props.name.length > 0
        ? environment === null
          ? gt`Creates ${{ path: props.pathPreview }}`
          : gt`Creates ${{ path: props.pathPreview }} on ${{ environment }}`
        : environment === null
          ? gt`Goes in ${{ root }}`
          : gt`Goes in ${{ root }} on ${{ environment }}`}
    </p>
  );
}
