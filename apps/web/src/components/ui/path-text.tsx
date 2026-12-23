import { Tooltip, TooltipPopup, TooltipTrigger } from "./tooltip";

/** A path on one line. Too long a one loses its start, so the name at its end stays readable. */
export function PathText({ path }: { readonly path: string }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={<span className="inline-block max-w-full truncate align-bottom [direction:rtl]" />}
      >
        <bdi dir="ltr">{path}</bdi>
      </TooltipTrigger>
      <TooltipPopup>{path}</TooltipPopup>
    </Tooltip>
  );
}
