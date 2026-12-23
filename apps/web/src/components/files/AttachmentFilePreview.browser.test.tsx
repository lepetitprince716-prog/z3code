import { act, fakeTimers, render, stubGlobal, type Screen } from "../../../test/render";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";

const { refresh, assetUrlState } = vi.hoisted(() => {
  return {
    refresh: vi.fn<() => Promise<string | null>>(),
    assetUrlState: vi.fn<() => import("~/assets/assetUrls").AssetUrlState>(),
  };
});

// Like the real hook, the callback is a new function whenever its resource object is.
const refreshers = new WeakMap<object, () => Promise<string | null>>();
vi.mock(import("~/assets/assetUrls"), async (original) => ({
  ...(await original()),
  useAssetUrlRefresh: (_environmentId, resource) => {
    if (!resource) return refresh;
    let callback = refreshers.get(resource);
    if (!callback) refreshers.set(resource, (callback = () => refresh()));
    return callback;
  },
  useAssetUrlState: assetUrlState,
}));
// The real source view highlights through a worker pool; the text it receives is what matters here.
// Never load the original: its highlighter graph can outlast waitFor on a cold CI browser.
vi.mock(import("./ReadOnlySourcePreview"), () => ({
  default: ({ text, wordWrap }: { text: string; wordWrap?: boolean }) => (
    <pre data-word-wrap={String(wordWrap)}>{text}</pre>
  ),
}));
import { AttachmentFilePreview } from "./AttachmentFilePreview";
import LargeTextViewer from "./LargeTextViewer";
import { MermaidFilePreview } from "./MermaidFilePreview";
import type { TextPreviewResult } from "./largeTextProtocol";
import { ToastProvider } from "~/components/ui/toast";

describe("page files", () => {
  it("runs a page file in the draft without the app's origin, in and out of its frame", async () => {
    localStorage.setItem("page-file-test", "secret");
    using _storage = { [Symbol.dispose]: () => localStorage.removeItem("page-file-test") };
    // The test page has no content policy, so the script runs and only its origin holds it back.
    const source = `<script>
      let read;
      try { read = localStorage.getItem("page-file-test"); } catch (error) { read = error.name; }
      parent.postMessage({ read, origin: self.origin }, "*");
    </script>`;
    const received: unknown[] = [];
    const onMessage = (event: MessageEvent) => received.push(event.data);
    window.addEventListener("message", onMessage);
    using _listener = { [Symbol.dispose]: () => window.removeEventListener("message", onMessage) };
    await using screen = await render(
      <AttachmentFilePreview
        name="page.html"
        mimeType="text/html"
        sizeBytes={source.length}
        file={new Blob([source], { type: "text/html" })}
      />,
    );
    const isolated = { read: "SecurityError", origin: "null" };
    await vi.waitFor(() => expect(received).toEqual([isolated]));

    // The same address outside the sandbox must hold the page back as well.
    const bare = document.createElement("iframe");
    bare.src = screen.container.querySelector("iframe")!.src;
    screen.container.append(bare);
    await vi.waitFor(() => expect(received).toEqual([isolated, isolated]));
  });

  it("shows the source of a draft page too large for a frame's address", async () => {
    const source = `<h1>Report</h1><!--${"x".repeat(1_500_000)}-->`;
    await using screen = await render(
      <AttachmentFilePreview
        name="page.html"
        mimeType="text/html"
        sizeBytes={source.length}
        file={new Blob([source], { type: "text/html" })}
      />,
    );
    await vi.waitFor(() =>
      expect(screen.container.querySelector("pre")?.textContent).toMatch(/^<h1>Report<\/h1>/),
    );
    expect(screen.container.querySelector("iframe")).toBeNull();
    await expect
      .element(screen.getByRole("button", { name: "Show rendered page" }))
      .not.toBeInTheDocument();
  });

  it("shows a page attached on another workstation, in a frame without its origin", async () => {
    refresh.mockResolvedValue("https://other.test/page.html");
    await using screen = await render(
      <AttachmentFilePreview
        name="page.html"
        mimeType="text/html"
        sizeBytes={15}
        asset={{ environmentId: EnvironmentId.make("other"), attachmentId: "page" }}
      />,
    );
    await vi.waitFor(() =>
      expect(screen.container.querySelector("iframe")?.src).toBe("https://other.test/page.html"),
    );
    expect(screen.container.querySelector("iframe")?.sandbox.contains("allow-same-origin")).toBe(
      false,
    );
  });
});

describe("draft images", () => {
  it("previews a draft SVG from a data URL", async () => {
    const file = new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"/>'], {
      type: "image/svg+xml",
    });
    await using screen = await render(
      <AttachmentFilePreview
        name="logo.svg"
        mimeType="image/svg+xml"
        sizeBytes={file.size}
        file={file}
      />,
    );
    await vi.waitFor(() =>
      expect(screen.container.querySelector("img")?.getAttribute("src")).toMatch(
        /^data:image\/svg\+xml;base64,/,
      ),
    );
  });

  it("reads a draft SVG again when retry is clicked after a failed read", async () => {
    const file = new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"/>'], {
      type: "image/svg+xml",
    });
    const read = file.arrayBuffer.bind(file);
    const arrayBuffer = vi
      .fn<() => Promise<ArrayBuffer>>()
      .mockRejectedValueOnce(new Error("read failed"))
      .mockImplementation(read);
    Object.defineProperty(file, "arrayBuffer", { value: arrayBuffer });
    await using screen = await render(
      <AttachmentFilePreview
        name="logo.svg"
        mimeType="image/svg+xml"
        sizeBytes={file.size}
        file={file}
      />,
    );
    await vi.waitFor(() =>
      expect(screen.container.querySelector('[role="alert"]')?.textContent).toContain(
        "The attachment is unavailable.",
      ),
    );
    await screen.getByRole("button", { name: "Try again" }).click();
    await vi.waitFor(() =>
      expect(screen.container.querySelector("img")?.getAttribute("src")).toMatch(
        /^data:image\/svg\+xml;base64,/,
      ),
    );
    expect(arrayBuffer).toHaveBeenCalledTimes(2);
  });
});

describe("large text preview recovery", () => {
  it("retains the workspace viewer across URL renewals and reloads revisions and manual refreshes", async () => {
    const { WorkspaceLargeTextPreview } = await import("./FilePreviewPanel");
    const original = URL.createObjectURL(new Blob(["original\n".repeat(1000)]));
    const changed = URL.createObjectURL(new Blob(["changed\n".repeat(1000)]));
    const workers: Worker[] = [];
    const indexed: Promise<void>[] = [];
    using _worker = stubGlobal(
      "Worker",
      class extends Worker {
        constructor(...args: ConstructorParameters<typeof Worker>) {
          super(...args);
          workers.push(this);
          indexed.push(
            new Promise((resolve) =>
              this.addEventListener("message", (event: MessageEvent<TextPreviewResult>) => {
                if (event.data.type === "meta" && event.data.complete) resolve();
              }),
            ),
          );
        }
      },
    );
    const preview = (mutation: string, key = 0) => (
      <div style={{ display: "flex", flexDirection: "column", height: 400, width: 600 }}>
        <WorkspaceLargeTextPreview
          key={key}
          environmentId={EnvironmentId.make("test")}
          threadRef={{ environmentId: EnvironmentId.make("test"), threadId: ThreadId.make("test") }}
          absolutePath="/repo/large.txt"
          draftCwd={null}
          name="large.txt"
          delimiter={null}
          markdownCwd={null}
          copyContents={{ current: null }}
          preview=""
          // Past the highlighted-source cap, so the worker-backed viewer under test renders.
          sizeBytes={128 * 1024 * 1024}
          workspaceMutationId={mutation}
          revealLine={null}
          revealRequestId={0}
          wordWrap
        />
      </div>
    );
    const state = (url: string, fileRevision?: string) =>
      assetUrlState.mockReturnValue({
        _tag: "Success",
        url,
        expiresAt: Date.now() + 3_600_000,
        ...(fileRevision === undefined ? {} : { fileRevision }),
      });
    refresh.mockResolvedValue(`${original}#renewed`);
    try {
      state(`${original}#initial`, "one");
      await using screen = await render(preview("first"));
      await vi.waitFor(() => expect(workers).toHaveLength(1));
      await vi.waitFor(() => expect(screen.container.textContent).toContain("original"));
      // A cold worker can take longer than waitFor allows to load and index on CI.
      await indexed[0];
      await vi.waitFor(() => expect(screen.container.textContent).toContain("1,000 lines"));
      const viewport = screen.container.querySelector<HTMLElement>('[tabindex="0"]')!;
      await act(() =>
        viewport.dispatchEvent(
          new WheelEvent("wheel", { deltaY: 250, bubbles: true, cancelable: true }),
        ),
      );
      await vi.waitFor(() => expect(viewport.scrollTop).toBeGreaterThan(0));
      const scrollTop = viewport.scrollTop;
      state(`${original}#renewed`, "one");
      await screen.rerender(preview("unrelated-command"));
      expect(screen.container.querySelector('[tabindex="0"]')).toBe(viewport);
      expect(viewport.scrollTop).toBe(scrollTop);
      expect(workers).toHaveLength(1);
      state(`${changed}#updated`, "two");
      await screen.rerender(preview("file-edit"));
      // The prefetched first screen paints before the worker starts, so wait for the worker itself.
      await vi.waitFor(() => expect(workers).toHaveLength(2));
      await vi.waitFor(() => expect(screen.container.textContent).toContain("changed"));
      await screen.rerender(preview("file-edit", 1));
      await vi.waitFor(() => expect(workers).toHaveLength(3));
      await vi.waitFor(() => expect(screen.container.textContent).toContain("changed"));
      state(`${original}#legacy`);
      await screen.rerender(preview("legacy-edit", 1));
      await vi.waitFor(() => expect(workers).toHaveLength(4));
      await vi.waitFor(() => expect(screen.container.textContent).toContain("original"));
      assetUrlState.mockReturnValue({ _tag: "Failure" });
      await screen.rerender(preview("legacy-edit", 1));
      expect(screen.container.textContent).toContain("Couldn't load file preview.");
      refresh.mockClear();
      refresh.mockImplementation(async () => {
        state(`${changed}#retried`);
        return changed;
      });
      await screen.getByRole("button", { name: "Try again" }).click();
      expect(refresh).toHaveBeenCalledOnce();
      await screen.rerender(preview("legacy-edit", 1));
      await vi.waitFor(() => expect(screen.container.textContent).toContain("changed"));
      expect(screen.container.querySelector('[role="alert"]')).toBeNull();
    } finally {
      URL.revokeObjectURL(original);
      URL.revokeObjectURL(changed);
    }
  });
});
describe("standalone Mermaid previews", () => {
  it.each([
    'A@{ "img": "//attacker.invalid/pixel.png" }',
    'A["<img src=//attacker.invalid/pixel.png>"]',
  ])("rejects resource syntax before Mermaid lays out %s", async (node) => {
    using imageSource = vi
      .spyOn(HTMLImageElement.prototype, "src", "set")
      .mockImplementation(() => {});
    await using screen = await render(<MermaidFilePreview text={`flowchart LR\n${node}`} />);
    // The first case loads the Mermaid viewer chunk, which can take over a second on a slow runner.
    await vi.waitFor(
      () =>
        expect(screen.container.querySelector('[role="alert"]')?.textContent).toContain(
          "Show Mermaid source",
        ),
      { timeout: 10_000 },
    );
    expect(imageSource).not.toHaveBeenCalled();
    expect(screen.container.querySelector("svg")).toBeNull();
  });
});

it("keeps an attachment URL when the parent passes a fresh asset object for the same attachment", async () => {
  const url = URL.createObjectURL(new Blob(["contents"], { type: "text/plain" }));
  refresh.mockReset().mockResolvedValue(url);
  const preview = () => (
    <AttachmentFilePreview
      name="report.txt"
      mimeType="text/plain"
      sizeBytes={8}
      asset={{ environmentId: EnvironmentId.make("test"), attachmentId: "report" }}
    />
  );
  try {
    await using screen = await render(preview());
    await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    // FilePreviewPanel rebuilds `asset` when an agent command completes.
    await screen.rerender(preview());
    expect(refresh).toHaveBeenCalledTimes(1);
  } finally {
    URL.revokeObjectURL(url);
  }
});

it.each(["draft", "thread"] as const)(
  "reads an unknown-size %s workspace file instead of treating it as empty",
  async (source) => {
    refresh.mockResolvedValue("https://example.test/binary.txt");
    using _fetch = stubGlobal(
      "fetch",
      vi.fn(async () => new Response("invalid\0text")),
    );
    await using screen = await render(
      <AttachmentFilePreview
        name="binary.txt"
        mimeType="application/octet-stream"
        sizeBytes={0}
        asset={{
          environmentId: EnvironmentId.make("test"),
          resource:
            source === "draft"
              ? { _tag: "draft-workspace-file", cwd: "/repo", path: "/repo/binary.txt" }
              : { _tag: "media-file", threadId: ThreadId.make("test"), path: "/repo/binary.txt" },
        }}
      />,
    );
    await vi.waitFor(() =>
      expect(screen.container.textContent).toContain(
        "This file contains binary data and cannot be shown as text.",
      ),
    );
    expect(fetch).toHaveBeenCalled();
    expect(screen.container.textContent).not.toContain("This file is empty.");
  },
);

it("refreshes authorization and retries a failed streamed attachment", async () => {
  const bad = URL.createObjectURL(new Blob(["invalid\0text"]));
  const good = URL.createObjectURL(new Blob(["recovered text\n"]));
  refresh
    .mockReset()
    .mockRejectedValueOnce(new Error("The attachment is unavailable."))
    .mockResolvedValueOnce(bad)
    .mockResolvedValue(good);
  try {
    await using screen = await render(
      <AttachmentFilePreview
        name="retry.txt"
        mimeType="text/plain"
        sizeBytes={2_000_000}
        asset={{ environmentId: EnvironmentId.make("test"), attachmentId: "retry" }}
      />,
    );
    await expect
      .element(screen.getByText("The attachment is unavailable.", { exact: true }))
      .toBeVisible();
    expect(screen.container.querySelector('button[aria-label="Copy contents"]')).toBeNull();

    await screen.getByRole("button", { name: "Try again" }).click();
    // A cold large-text worker can take longer than waitFor's default to boot on CI.
    await vi.waitFor(
      () => expect(screen.container.textContent).toContain("This file contains binary data."),
      { timeout: 10_000 },
    );
    await act(() =>
      screen.container.querySelector<HTMLButtonElement>('[role="alert"] button')!.click(),
    );
    await vi.waitFor(() => expect(screen.container.textContent).toContain("recovered text"));
    await expect.element(screen.getByRole("button", { name: "Copy contents" })).toBeVisible();
    expect(refresh).toHaveBeenCalledTimes(3);
  } finally {
    URL.revokeObjectURL(bad);
    URL.revokeObjectURL(good);
  }
});

it("reports a denied clipboard write when copying an attached file's contents", async () => {
  const file = new File(["attached notes\n"], "notes.txt", { type: "text/plain" });
  await using screen = await render(
    <ToastProvider timeout={0}>
      <AttachmentFilePreview
        name="notes.txt"
        mimeType="text/plain"
        sizeBytes={file.size}
        file={file}
      />
    </ToastProvider>,
  );
  using write = vi
    .spyOn(navigator.clipboard, "writeText")
    .mockRejectedValue(new DOMException("Write permission denied.", "NotAllowedError"));
  await screen.getByRole("button", { name: "Copy contents" }).click();
  await expect.element(page.getByText("Couldn't copy file")).toBeVisible();
  expect(write).toHaveBeenCalledWith("attached notes\n");
  expect(screen.getByRole("button", { name: "Copied" }).query()).toBeNull();
});

it("copies every indexed line rather than the mounted preview rows", async () => {
  const text = Array.from({ length: 10_000 }, (_, i) => `line-${i}`).join("\n");
  const copyContents = { current: null as (() => Promise<string>) | null };
  await using screen = await render(
    <LargeTextViewer name="whole.txt" text={text} delimiter={null} copyContents={copyContents} />,
  );
  await vi.waitFor(() => expect(screen.container.textContent).toContain("line-0"));
  // Copy rejects until the worker finishes indexing, which a cold worker can delay past waitFor's default on CI.
  await vi.waitFor(async () => expect(await copyContents.current!()).toBe(text), {
    timeout: 10_000,
  });
  const first = copyContents.current!();
  await expect(copyContents.current!()).rejects.toThrow("Another copy is in progress.");
  expect(await first).toBe(text);
  expect(await copyContents.current!()).toBe(text);
  expect(screen.container.querySelector('[role="alert"]')).toBeNull();
});

it.each([["two.csv", "text/csv", "name,count\nAda,1\nGrace,2\n", "2 rows · 2 columns ·"]] as const)(
  "labels the counts of %s in the status line",
  async (name, mimeType, text, label) => {
    const file = new Blob([text], { type: mimeType });
    await using screen = await render(
      <AttachmentFilePreview name={name} mimeType={mimeType} sizeBytes={file.size} file={file} />,
    );
    const status = () => screen.container.querySelector('[role="status"]')?.textContent ?? "";
    // A cold large-text worker can take longer than waitFor's default to boot on CI.
    await vi.waitFor(() => expect(status()).toMatch(/ [KM]?B$/), { timeout: 10_000 });
    expect(status()).toContain(label);
  },
);

it("toggles a Mermaid attachment between diagram and source through the lazy preview", async () => {
  const text = "flowchart LR\nA --> B";
  const file = new Blob([text], { type: "text/vnd.mermaid" });
  await using screen = await render(
    <AttachmentFilePreview
      name="diagram.mmd"
      mimeType={file.type}
      sizeBytes={file.size}
      file={file}
    />,
  );
  await vi.waitFor(() =>
    expect(screen.container.querySelector("[data-markdown-mermaid] svg path")).not.toBeNull(),
  );
  await screen.getByRole("button", { name: "Expand diagram" }).click();
  await vi.waitFor(() => {
    const image = document.querySelector<HTMLImageElement>('[role="dialog"] img');
    expect(image?.alt).toBe("Mermaid diagram");
    expect(image?.naturalWidth).toBeGreaterThan(0);
  });
  await page.getByRole("button", { name: "Close image preview" }).click();
  await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
  await screen.getByRole("button", { name: "Show Mermaid source" }).click();
  await vi.waitFor(() => expect(screen.container.querySelector("pre")?.textContent).toBe(text));
  await screen.getByRole("button", { name: "Show rendered diagram" }).click();
  await vi.waitFor(() =>
    expect(screen.container.querySelector("[data-markdown-mermaid] svg path")).not.toBeNull(),
  );
  expect(screen.container.querySelector('[role="alert"]')).toBeNull();
});

it("finds text in a rendered Markdown attachment while focus is on the panel header", async () => {
  const file = new Blob(
    ["# Notes\n\nThe **quarter**master signs.\n\nA second quartermaster waits.\n"],
    { type: "text/markdown" },
  );
  await using screen = await render(
    <div data-preview-panel-mode="inline">
      <AttachmentFilePreview
        name="notes.md"
        mimeType={file.type}
        sizeBytes={file.size}
        file={file}
      />
    </div>,
  );
  await expect.element(screen.getByText("A second quartermaster waits.")).toBeVisible();
  // Where focus is after "Show rendered markdown": on the header, outside the rendered text.
  (screen.getByRole("button", { name: "Show markdown source" }).element() as HTMLElement).focus();
  await userEvent.keyboard("{ControlOrMeta>}f{/ControlOrMeta}");
  const find = screen.getByRole("searchbox", { name: "Find in file" });
  await expect.element(find).toHaveFocus();
  // The first match starts in bold text and ends outside it.
  await userEvent.keyboard("quartermaster");
  await expect.element(screen.getByRole("status")).toHaveTextContent("1/2");
  await userEvent.keyboard("{Enter}");
  await expect.element(screen.getByRole("status")).toHaveTextContent("2/2");
  // The match styles in index.css apply only under this marker.
  const marked = () => document.querySelector("[data-file-find-highlights]");
  expect(marked()?.textContent).toContain("A second quartermaster waits.");
  await userEvent.keyboard("{Escape}");
  await expect.element(find).not.toBeInTheDocument();
  expect(marked()).toBeNull();
});

it("keeps an unchanged workspace HTML page loaded across commands and renews its grant", async () => {
  const { WorkspaceBrowserPreview } = await import("./FilePreviewPanel");
  const preview = (mutation: string) => (
    <WorkspaceBrowserPreview
      environmentId={EnvironmentId.make("test")}
      threadRef={{ environmentId: EnvironmentId.make("test"), threadId: ThreadId.make("test") }}
      draft={false}
      workspaceRoot="/repo"
      absolutePath="/repo/report.html"
      title="Report"
      workspaceMutationId={mutation}
    />
  );
  const minted = (url: string, fileRevision: string, expiresAt: number) =>
    assetUrlState.mockReturnValue({ _tag: "Success", url, expiresAt, fileRevision });
  const shownSrc = (screen: Screen) =>
    screen.container.querySelector("iframe")?.getAttribute("src");
  refresh.mockReset();
  using _timers = fakeTimers();
  vi.setSystemTime(0);
  const expiresAt = 60 * 60_000;
  minted("data:text/html,original", "one", expiresAt);
  await using screen = await render(preview("first"));
  const opened = screen.container.querySelector("iframe");
  expect(shownSrc(screen)).toMatch(/^data:text\/html,original/);

  // Agent commands re-mint the URL; the page and everything it loaded are unchanged.
  minted("data:text/html,renewed", "one", expiresAt + 30 * 60_000);
  await screen.rerender(preview("second"));
  await screen.rerender(preview("third"));
  expect(screen.container.querySelector("iframe")).toBe(opened);
  expect(shownSrc(screen)).toMatch(/^data:text\/html,original/);
  expect(refresh).not.toHaveBeenCalled();

  // Its grant is about to expire, so the page moves to the URL minted since.
  await act(() => vi.advanceTimersByTime(59 * 60_000));
  expect(shownSrc(screen)).toMatch(/^data:text\/html,renewed/);
  expect(refresh).not.toHaveBeenCalled();

  // With no command since, the page asks for a fresh URL itself and moves to it.
  refresh.mockResolvedValue(null);
  await act(() => vi.advanceTimersByTime(30 * 60_000));
  expect(refresh).toHaveBeenCalledTimes(1);
  minted("data:text/html,renewed-again", "one", expiresAt + 90 * 60_000);
  await screen.rerender(preview("third"));
  expect(shownSrc(screen)).toMatch(/^data:text\/html,renewed-again/);

  minted("data:text/html,edited", "two", expiresAt + 90 * 60_000);
  await screen.rerender(preview("fourth"));
  expect(shownSrc(screen)).toMatch(/^data:text\/html,edited/);
});
