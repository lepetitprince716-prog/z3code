const LAST_FAILURE_KEY = "t3code:boot-failed-at";
const REPEAT_FAILURE_MS = 5 * 60_000;
const MAX_CAUSES = 3;
const MAX_ERROR_CHARS = 6_000;

// This page appears when the app's own code did not load, so it carries its few sentences itself.
const ENGLISH = {
  // oxlint-disable-next-line t3code/no-untranslated-copy -- boot failure page renders before the i18n runtime loads
  title: "z3code couldn't start",
  offline: "This browser appears to be offline. Check the connection, then reload.",
  unknown: "The cause is unknown. Try reloading first.",
  reload: "Reload",
  copyDetails: "Copy error details",
  copied: "Copied",
  copyBlocked: "Copying was blocked. The text is selected, so you can copy it yourself.",
  pressToCopy: (keys: string) => `Press ${keys} to copy`,
  details: "Error details",
  detailsNote: "Details may include local file paths and names. Check before sharing.",
};
const CHINESE: typeof ENGLISH = {
  // oxlint-disable-next-line t3code/no-untranslated-copy -- boot failure page renders before the i18n runtime loads
  title: "z3code 无法启动",
  offline: "浏览器似乎已离线。请检查网络，然后重新加载。",
  unknown: "原因不明。请先重新加载试试。",
  reload: "重新加载",
  copyDetails: "复制错误详情",
  copied: "已复制",
  copyBlocked: "浏览器不允许复制。文字已选中，你可以自己复制。",
  pressToCopy: (keys) => `按 ${keys} 复制`,
  details: "错误详情",
  detailsNote: "详情里可能有本机的文件路径和名称。分享前请先看一遍。",
};

function safeString(value: unknown) {
  try {
    return String(value);
  } catch {
    return "";
  }
}

function describeOne(value: unknown) {
  if (value instanceof Error) {
    const header = value.message ? `${value.name}: ${value.message}` : value.name;
    // V8 stacks start with the header; Safari and Firefox stacks do not.
    const stack = typeof value.stack === "string" ? value.stack : "";
    return stack === header || stack.startsWith(`${header}\n`)
      ? stack
      : [header, stack].filter(Boolean).join("\n");
  }
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value) ?? safeString(value);
  } catch {
    return safeString(value);
  }
}

/** Hosts can name private machines, and pairing tokens live in query strings and hashes. */
function redact(text: string) {
  return text
    .replace(/\b[a-z][\w+.-]*:\/\/[^\s/?#'"()]+/gi, "")
    .replace(/[?#][^\s'"()]*=[^\s'"()]*?((?::\d+){1,2})?(?=[\s'"()]|$)/g, "$1");
}

export interface BootErrorEnvironment {
  readonly version: string;
  readonly channel: string;
  readonly surface: "web";
  readonly platform: string;
  readonly userAgent: string;
  readonly time: string;
}

/** Plain text that is shown and copied as-is, so users see exactly what they share. */
export function buildErrorReport(error: unknown, environment: BootErrorEnvironment) {
  const parts: Array<string> = [];
  const seen = new Set<unknown>();
  let current = error;
  while (current != null && !seen.has(current) && parts.length <= MAX_CAUSES) {
    seen.add(current);
    const text = describeOne(current);
    parts.push(parts.length === 0 ? text : `Caused by: ${text}`);
    current = current instanceof Error ? current.cause : undefined;
  }
  let details = redact(parts.join("\n") || "(no error message)");
  if (details.length > MAX_ERROR_CHARS) {
    let end = MAX_ERROR_CHARS;
    const last = details.charCodeAt(end - 1);
    if (last >= 0xd800 && last <= 0xdbff) end -= 1;
    details = `${details.slice(0, end)}\n[truncated]`;
  }
  return [
    details,
    "",
    `Version: ${environment.version}`,
    `Channel: ${environment.channel}`,
    `Surface: ${environment.surface}`,
    `Platform: ${environment.platform}`,
    `User agent: ${environment.userAgent}`,
    `Time: ${environment.time}`,
  ].join("\n");
}

function readEnvironment(): BootErrorEnvironment {
  const version = import.meta.env.APP_VERSION;
  return {
    version,
    channel:
      import.meta.env.VITE_RELEASE_CHANNEL || /-(nightly|preview)\./.exec(version)?.[1] || "stable",
    surface: "web",
    platform: navigator.platform,
    userAgent: navigator.userAgent,
    time: new Date().toISOString(),
  };
}

/** Whether startup already failed in this tab a moment ago. */
export function startFailedRecently() {
  try {
    return Date.now() - Number(sessionStorage.getItem(LAST_FAILURE_KEY)) < REPEAT_FAILURE_MS;
  } catch {
    return false;
  }
}

function rememberFailure() {
  try {
    sessionStorage.setItem(LAST_FAILURE_KEY, String(Date.now()));
  } catch {
    // Without storage every failure reads as the first one.
  }
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  children: ReadonlyArray<Node | string> = [],
) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function selectContents(target: HTMLElement) {
  const range = document.createRange();
  range.selectNodeContents(target);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

function copySelection() {
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  }
}

/** Plain http has no Clipboard API, but the legacy copy command still works on a selection. */
function copyText(
  target: HTMLElement,
  copy: typeof ENGLISH,
  onCopied: () => void,
  onBlocked: (hint: string) => void,
) {
  const fallback = () => {
    selectContents(target);
    if (copySelection()) return onCopied();
    onBlocked(copy.pressToCopy(/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘C" : "Ctrl+C"));
  };
  const clipboard = window.isSecureContext ? navigator.clipboard : undefined;
  if (typeof clipboard?.writeText !== "function") return fallback();
  clipboard.writeText(target.textContent ?? "").then(onCopied, fallback);
}

export function showBootError(error: unknown) {
  console.error("z3code failed to start.", error);
  const bootShell = document.getElementById("boot-shell");
  if (!bootShell) return;

  const environment = readEnvironment();
  const offline = navigator.onLine === false;
  const copy = /^zh\b/i.test(navigator.language) ? CHINESE : ENGLISH;

  const status = element("span", { className: "boot-error-sr" });
  status.setAttribute("aria-live", "polite");
  // Clearing first makes screen readers announce a repeated message.
  let announcement: ReturnType<typeof setTimeout> | undefined;
  const announce = (text: string) => {
    clearTimeout(announcement);
    status.textContent = "";
    announcement = setTimeout(() => (status.textContent = text), 100);
  };

  const message = element("div", {}, [
    element("h1", { textContent: copy.title }),
    element("p", {
      textContent: offline ? copy.offline : copy.unknown,
    }),
  ]);
  message.setAttribute("role", "alert");

  const reload = element("button", {
    id: "boot-error-reload",
    type: "button",
    textContent: copy.reload,
  });
  reload.addEventListener("click", () => window.location.reload());

  let report = "(no error message)";
  try {
    report = buildErrorReport(error, environment);
  } catch (reportError) {
    console.warn("Could not describe the startup error.", reportError);
  }
  const details = element("pre", { id: "boot-error-details", tabIndex: 0, textContent: report });
  const copyDetails = element("button", { type: "button", textContent: copy.copyDetails });
  copyDetails.addEventListener("click", () =>
    copyText(
      details,
      copy,
      () => {
        copyDetails.textContent = copy.copied;
        announce(copy.copied);
      },
      (hint) => {
        copyDetails.textContent = hint;
        announce(copy.copyBlocked);
      },
    ),
  );

  const more = element("details", { open: startFailedRecently() }, [
    element("summary", { textContent: copy.details }),
    element("div", {}, [
      details,
      element("p", {
        textContent: copy.detailsNote,
      }),
      element("div", { id: "boot-error-report" }, [copyDetails]),
    ]),
  ]);

  rememberFailure();
  const mark = document.getElementById("boot-shell-logo");
  bootShell.replaceChildren(
    element("div", { id: "boot-error" }, [
      ...(mark ? [mark] : []),
      message,
      element("div", { id: "boot-error-actions" }, [reload]),
      more,
      status,
    ]),
  );
}
