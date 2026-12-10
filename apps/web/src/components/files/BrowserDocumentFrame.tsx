import { type ScopedThreadRef } from "@t3tools/contracts";
import {
  type FilePreviewScroll,
  filePreviewRestoreScrollMessage,
  isFilePreviewScrollRestored,
  readFilePreviewScroll,
} from "@t3tools/shared/htmlRender";
import { lazy, type ReactNode, Suspense, useEffect, useEffectEvent, useRef, useState } from "react";
import { isElectron } from "~/env";
import { FileSurfaceLoading } from "./fileSurfaceChrome";
import type { PdfViewState } from "./PdfViewer";

import { useOpenLink } from "~/browser/useOpenLink";

export const isPdfPreviewFile = (path: string): boolean => /\.pdf$/i.test(path);

const PdfViewer = lazy(() => import("./PdfViewer"));

// The document stays mounted while each revision gets a fresh PDF.js document.
function PdfDocument(props: {
  src: string;
  title: string;
  documentKey: string;
  isLocalFile: boolean;
  threadRef: ScopedThreadRef | undefined;
  actions?: ReactNode;
}) {
  const [view, setView] = useState<PdfViewState>({ page: 0, offset: 0, zoom: null, left: 0 });
  return (
    <PdfDocumentRevision
      key={props.documentKey}
      src={props.src}
      title={props.title}
      isLocalFile={props.isLocalFile}
      positionKey={props.documentKey}
      initialView={view}
      onViewChange={setView}
      threadRef={props.threadRef}
      actions={props.actions}
    />
  );
}

// Keep signed URL renewals from reloading the same revision.
function PdfDocumentRevision(props: {
  src: string;
  title: string;
  isLocalFile: boolean;
  positionKey: string;
  initialView: PdfViewState;
  onViewChange: (view: PdfViewState) => void;
  threadRef: ScopedThreadRef | undefined;
  actions?: ReactNode;
}) {
  const [src] = useState(props.src);
  const openLink = useOpenLink(props.threadRef);
  // The Electron shell does not enable PDF plugins. WebKit embeds on iOS
  // expose only the first page, even when pdfViewerEnabled reports support.
  const native =
    props.isLocalFile &&
    !isElectron &&
    navigator.pdfViewerEnabled &&
    !/iPad|iPhone|iPod/.test(navigator.userAgent) &&
    !(navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  return native ? (
    // oxlint-disable-next-line react/iframe-missing-sandbox -- Chromium's PDF plugin requires an unsandboxed frame; src is an exact-file asset grant.
    <iframe
      src={`${src.split("#", 1)[0]}#navpanes=0&view=FitH`}
      title={props.title}
      className="block h-full min-h-0 w-full flex-1 border-0 bg-white"
    />
  ) : (
    <Suspense fallback={<FileSurfaceLoading />}>
      <PdfViewer
        src={props.src}
        title={props.title}
        isLocalFile={props.isLocalFile}
        positionKey={props.positionKey}
        initialView={props.initialView}
        onViewChange={props.onViewChange}
        onOpenLink={(url, event) => {
          void openLink(url, { event }).catch((cause: unknown) => console.error(cause));
        }}
        actions={props.actions}
      />
    </Suspense>
  );
}

/**
 * HTML runs in a sandboxed frame with an opaque origin, so a page cannot reach
 * the app's session or storage. PDFs use a native viewer or the lazy PDF.js fallback.
 */
export function BrowserDocumentFrame(props: {
  readonly src: string;
  readonly title: string;
  readonly pdf: boolean;
  readonly isLocalFile?: boolean;
  readonly threadRef?: ScopedThreadRef | undefined;
  /** Stable resource identity and revision; defaults to src for callers that reload on URL changes. */
  readonly documentKey?: string | undefined;
  /** Resource identity without its revision, so PDF reloads can retain the reading position. */
  readonly documentId?: string | undefined;
  /** Toolbar actions for the in-app PDF viewer; Chromium's own viewer brings its own. */
  readonly pdfActions?: ReactNode;
}) {
  const key = props.documentKey ?? props.src;
  return props.pdf ? (
    <PdfDocument
      key={props.documentId ?? key}
      documentKey={key}
      isLocalFile={props.isLocalFile === true || props.src.startsWith("blob:")}
      src={props.src}
      title={props.title}
      threadRef={props.threadRef}
      actions={props.pdfActions}
    />
  ) : (
    <FileDocument
      key={props.documentId ?? key}
      documentKey={key}
      src={props.src}
      title={props.title}
    />
  );
}

interface FileDocumentRevision {
  readonly key: string;
  readonly src: string;
}

interface FileDocumentFrames {
  readonly shown: FileDocumentRevision;
  readonly next: FileDocumentRevision | null;
}

// Identity, not key, so a late load from a replaced frame cannot uncover a newer unloaded one.
const showRevision =
  (next: FileDocumentRevision) =>
  (current: FileDocumentFrames): FileDocumentFrames =>
    current.next === next ? { shown: next, next: null } : current;

// A page whose load never fires (a stalled subresource) must not pin the previous revision.
const FILE_DOCUMENT_SWAP_TIMEOUT_MS = 5_000;

// URL renewals keep a revision's first URL, so they do not discard form input or scroll. A new
// revision loads beneath the page on screen, takes its scroll position and replaces it once
// painted, so no blank frame shows and the reader keeps their place.
function FileDocument(props: {
  readonly documentKey: string;
  readonly src: string;
  readonly title: string;
}) {
  const [frames, setFrames] = useState<FileDocumentFrames>(() => ({
    shown: { key: props.documentKey, src: props.src },
    next: null,
  }));
  if ((frames.next ?? frames.shown).key !== props.documentKey) {
    setFrames({
      shown: frames.shown,
      next:
        frames.shown.key === props.documentKey ? null : { key: props.documentKey, src: props.src },
    });
  }
  const { next } = frames;
  const shownFrame = useRef<HTMLIFrameElement>(null);
  const nextFrame = useRef<HTMLIFrameElement>(null);
  // The page reports its scroll position (see FILE_PREVIEW_SCROLL_SCRIPT); the next revision
  // scrolls there before it is uncovered.
  const scroll = useRef<FilePreviewScroll | null>(null);
  // Two frames let the browser paint the incoming page before it is uncovered.
  const reveal = (revision: FileDocumentRevision) =>
    requestAnimationFrame(() => requestAnimationFrame(() => setFrames(showRevision(revision))));
  const onFrameMessage = useEffectEvent((event: MessageEvent) => {
    const position = readFilePreviewScroll(event.data);
    if (position !== undefined) {
      if (event.source === shownFrame.current?.contentWindow) scroll.current = position;
    } else if (
      next !== null &&
      event.source === nextFrame.current?.contentWindow &&
      isFilePreviewScrollRestored(event.data)
    ) {
      reveal(next);
    }
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- listens for the frames' scroll reports
  useEffect(() => {
    const onMessage = (event: MessageEvent) => onFrameMessage(event);
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- swaps in a revision whose load event never arrives
  useEffect(() => {
    if (next === null) return;
    const timer = setTimeout(() => setFrames(showRevision(next)), FILE_DOCUMENT_SWAP_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [next]);
  // The shown frame stays last so it paints on top and is never moved, which would reload it.
  return (
    <div className="relative min-h-0 flex-1">
      {[next, frames.shown].map((revision) =>
        revision === null ? null : (
          <iframe
            key={revision.key}
            ref={revision === next ? nextFrame : shownFrame}
            src={revision.src}
            title={props.title}
            className="absolute inset-0 size-full border-0"
            style={{ backgroundColor: "Canvas" }}
            sandbox="allow-scripts allow-forms allow-popups allow-downloads"
            inert={revision === next}
            aria-hidden={revision === next ? true : undefined}
            onLoad={
              revision === next
                ? (event) => {
                    if (scroll.current === null) {
                      reveal(revision);
                      return;
                    }
                    event.currentTarget.contentWindow?.postMessage(
                      filePreviewRestoreScrollMessage(scroll.current),
                      "*",
                    );
                  }
                : undefined
            }
          />
        ),
      )}
    </div>
  );
}
