import { useGT } from "gt-react";
import { DownloadIcon, ExternalLinkIcon } from "lucide-react";

import { Button } from "../ui/button";

export function OpenMediaLink(props: {
  readonly src: string | null | undefined;
  readonly fileName?: string | undefined;
  readonly className?: string | undefined;
}) {
  const gt = useGT();
  const url = props.src;
  if (!url) return null;
  let isBlob = false;
  try {
    const protocol = new URL(url).protocol;
    if (protocol !== "http:" && protocol !== "https:" && protocol !== "blob:") return null;
    isBlob = protocol === "blob:";
  } catch {
    return null;
  }
  return (
    <Button
      size="sm"
      variant="secondary"
      className={props.className}
      render={
        <a
          href={url}
          target={isBlob ? undefined : "_blank"}
          download={isBlob ? props.fileName || true : undefined}
          rel="noopener noreferrer"
        />
      }
    >
      {isBlob ? <DownloadIcon /> : <ExternalLinkIcon />}
      {isBlob ? gt`Download video` : gt`Open in browser`}
    </Button>
  );
}
