// @effect-diagnostics nodeBuiltinImport:off - The catalog is a file on disk.
import * as NodeFS from "node:fs";

import {
  AssetWorkspaceAssetNotFoundError,
  BrowserBackendError,
  EnvironmentAuthInvalidError,
  EnvironmentAuthorizationError,
  ExternalLauncherCommandNotFoundError,
  ExternalLauncherEditorSpawnError,
  FilesystemBrowseError,
  GitCommandError,
  GitManagerError,
  InstructionsError,
  KeybindingsConfigError,
  OrchestrationV2ThreadLaunchError,
  PeerLinkError,
  CommandId,
  ProjectId,
  ProjectReadFileError,
  ScheduledTaskError,
  TerminalCwdNotFoundError,
  TerminalWriteError,
  TextGenerationError,
  ThreadId,
} from "@t3tools/contracts";
import { RemotePairingTokenMissingError } from "@t3tools/shared/remote";
import { initializeGT, m } from "gt-i18n";
import { beforeAll, describe, expect, it } from "vite-plus/test";

import { SERVER_SENTENCES } from "./serverSentences.ts";
import { errorDisplayMessage, serverFailureText, thrownErrorMessage } from "./translatable.ts";

const catalog = new URL("../../../../apps/web/src/i18n/translations/zh.json", import.meta.url);

beforeAll(() =>
  initializeGT({
    defaultLocale: "en",
    locales: ["en", "zh"],
    locale: "zh",
    loadTranslations: async () => JSON.parse(NodeFS.readFileSync(catalog, "utf8")),
  }),
);

const gitError = (fields: { detail: string; reason?: "branch_already_exists" }) =>
  new GitCommandError({ operation: "GitVcsDriver.run", command: "git", cwd: "/work", ...fields });

const launchError = (message: string) =>
  new OrchestrationV2ThreadLaunchError({
    commandId: CommandId.make("command-1"),
    projectId: ProjectId.make("project-1"),
    message,
  });

describe("contract errors on screen", () => {
  it.each<[string, Error, string, string]>([
    [
      "an editor that is not installed",
      new ExternalLauncherCommandNotFoundError({ editor: "vscode", command: "code" }),
      "Couldn't find VS Code on the workstation. Install it with its code command, or choose another editor.",
      "在工位上找不到 VS Code。请安装它和它的 code 命令，或换一个编辑器。",
    ],
    [
      "a file manager that did not start",
      new ExternalLauncherEditorSpawnError({
        editor: "file-manager",
        target: "/work/a.ts",
        command: "xdg-open",
        args: ["/work/a.ts"],
        cause: new Error("spawn failed"),
      }),
      "Couldn't open /work/a.ts in the file manager.",
      "无法在文件管理器中打开 /work/a.ts。",
    ],
    [
      "a terminal whose folder is gone",
      new TerminalCwdNotFoundError({ cwd: "/work/gone" }),
      "Couldn't open the terminal because its folder /work/gone no longer exists. Restore the folder, then try again.",
      "无法打开终端：它的文件夹 /work/gone 已不存在。请恢复该文件夹后重试。",
    ],
    [
      "terminal input that did not arrive",
      new TerminalWriteError({
        threadId: "thread-1",
        terminalId: "terminal-1",
        terminalPid: 42,
        cause: new Error("closed"),
      }),
      "Couldn't send this to the terminal. If it happens again, open a new one.",
      "无法发送到终端。如果再次出现，请新开一个终端。",
    ],
    [
      "a branch name that is taken",
      gitError({ detail: "git branch create failed", reason: "branch_already_exists" }),
      "A branch with this name already exists. Choose another name.",
      "已有同名分支，请换一个名称。",
    ],
    [
      "a checkout two threads work in",
      gitError({
        detail:
          "'Fix login' and 'Add tests' are still working in this checkout. Wait for them to finish, or use a worktree for a separate branch.",
      }),
      "“Fix login” and “Add tests” are still working in this checkout. Wait for them to finish, or use a worktree for a separate branch.",
      "“Fix login”和“Add tests”仍在此工作副本中工作。请等它们完成，或用工作树开一个单独的分支。",
    ],
    [
      "what Git said behind a sentence of the server",
      gitError({ detail: "Could not create the worktree folder: fatal: disk quota exceeded" }),
      "Couldn't create the worktree's folder. fatal: disk quota exceeded",
      "无法创建工作树的文件夹。fatal: disk quota exceeded",
    ],
    [
      "Git's own words",
      new GitManagerError({
        operation: "GitManager.runStackedAction",
        cwd: "/work",
        detail: "fatal: bad object",
      }),
      "Git couldn't finish this: fatal: bad object",
      "Git 无法完成此操作：fatal: bad object",
    ],
    [
      "a base branch that does not exist",
      launchError('Base ref "nope" does not resolve to a commit in project "Shop" (/work/shop).'),
      "Couldn't find the branch or commit “nope” in Shop. Choose another one.",
      "在 Shop 中找不到分支或提交“nope”，请另选一个。",
    ],
    [
      "a permission this connection lacks",
      new EnvironmentAuthorizationError({
        message: "The authenticated token is missing required scope: terminal:operate.",
        requiredScope: "terminal:operate",
      }),
      "This connection cannot use terminals. Pair this device again with a link that allows it.",
      "此连接无权使用终端。请用包含该权限的链接重新配对此设备。",
    ],
    [
      "an expired sign-in",
      new EnvironmentAuthInvalidError({
        code: "auth_invalid",
        reason: "invalid_credential",
        credentialFailureReason: "session_expired",
        traceId: "trace-1",
      }),
      "The sign-in expired. Pair this device again.",
      "登录已过期。请重新配对此设备。",
    ],
    [
      "why a linked workstation did not answer",
      new PeerLinkError({
        reason: "unreachable",
        message:
          "This environment could not reach Studio: http://studio.test did not answer (ECONNREFUSED).",
      }),
      "Couldn't reach Studio from this workstation. http://studio.test did not answer (ECONNREFUSED).",
      "无法从此工位访问 Studio。http://studio.test 没有应答（ECONNREFUSED）。",
    ],
    [
      "a folder that is gone",
      new FilesystemBrowseError({
        partialPath: "/work/gone/",
        parentPath: "/work/gone",
        failure: "read_directory_failed",
        pathMissing: true,
      }),
      "Couldn't find /work/gone. It may have been moved or deleted.",
      "找不到 /work/gone，它可能已被移动或删除。",
    ],
    [
      "a file outside the project",
      new ProjectReadFileError({
        cwd: "/work",
        relativePath: "../secret",
        failure: "workspace_path_outside_root",
      }),
      "../secret is outside the project's folder.",
      "../secret 在项目文件夹之外。",
    ],
    [
      "a missing media file",
      new AssetWorkspaceAssetNotFoundError({
        resource: { _tag: "media-file", threadId: ThreadId.make("thread-1"), path: "~/a.png" },
        checkedPath: "/home/me/a.png",
      }),
      "Couldn't find /home/me/a.png. It may have been moved or deleted.",
      "找不到 /home/me/a.png，它可能已被移动或删除。",
    ],
    [
      "a shortcut file that is not a list",
      new KeybindingsConfigError({ configPath: "/data/keys.json", detail: "expected JSON array" }),
      "Couldn't read the keyboard shortcuts because /data/keys.json is not a valid list. Fix the file, then try again.",
      "无法读取快捷键：/data/keys.json 不是有效的列表。请修正该文件后重试。",
    ],
    [
      "an instruction file that cannot be written",
      new InstructionsError({ reason: "io", message: "Could not write /home/me/AGENTS.md." }),
      "Couldn't write /home/me/AGENTS.md. Check that you have access to it.",
      "无法写入 /home/me/AGENTS.md。请检查你是否有权限访问它。",
    ],
    [
      "a deleted scheduled task",
      new ScheduledTaskError({ message: "Schedule task not found." }),
      "Couldn't find this scheduled task. It may have been deleted.",
      "找不到此定时任务，它可能已被删除。",
    ],
    [
      "a provider that took too long to write text",
      new TextGenerationError({
        operation: "generateCommitMessage",
        detail: "Codex CLI request timed out.",
      }),
      "Codex took too long to answer. Try again.",
      "Codex 太久没有应答，请重试。",
    ],
    [
      "a pairing link without its code",
      new RemotePairingTokenMissingError({ host: "https://desk.example.com" }),
      "The pairing link has no code in it. Copy the whole link again.",
      "配对链接里没有配对码。请重新复制完整的链接。",
    ],
    [
      "a project whose folder is gone",
      new ProjectReadFileError({
        cwd: "/work/app",
        relativePath: "src/a.ts",
        failure: "operation_failed",
        operation: "realpath-workspace-root",
      }),
      "Couldn't find the project's folder /work/app. It may have been moved or deleted.",
      "找不到项目文件夹 /work/app，它可能已被移动或删除。",
    ],
  ])("says %s in both languages", (_case, error, english, chinese) => {
    expect(errorDisplayMessage(error)).toBe(english);
    expect(errorDisplayMessage(error, m)).toBe(chinese);
    expect(thrownErrorMessage(error, m)).toBe(chinese);
  });

  it.each<[string, string, string]>([
    [
      "Failed to spawn PTY process with node-pty. Tried shells: /bin/zsh, /bin/sh.",
      "Couldn't start the terminal with /bin/zsh, /bin/sh. Check the default shell on the workstation.",
      "无法用 /bin/zsh, /bin/sh 启动终端。请检查工位的默认 shell。",
    ],
    [
      "The provider session could not be opened: the provider process exited with code 1. Check the server logs for the provider's output, then retry the turn.",
      "Couldn't open the provider's session. The provider's process exited with code 1. Check the server logs for the provider's output, then retry the turn.",
      "无法打开提供商的会话。提供商的进程已退出，退出码 1。请在服务器日志中查看提供商的输出，然后重试这一轮。",
    ],
    [
      "Workspace preparation failed during worktree creation: disk is full",
      "Couldn't prepare the thread's folder. disk is full",
      "无法准备会话的文件夹。disk is full",
    ],
    ["pnpm: command not found", "pnpm: command not found", "pnpm: command not found"],
  ])("reads the failure the server recorded as %j", (sent, english, chinese) => {
    expect(serverFailureText(sent)).toBe(english);
    expect(serverFailureText(sent, m)).toBe(chinese);
  });

  it("keeps the message of an error or a sentence the table does not know", () => {
    const unknownSentence = new ScheduledTaskError({ message: "The moon is in the way." });
    const leftOut = new BrowserBackendError({ operation: "guide", cause: "gone" });
    for (const error of [unknownSentence, leftOut, new Error("fatal: {not} a 'message'")]) {
      expect(errorDisplayMessage(error, m)).toBe(error.message);
    }
  });

  it("knows only sentences the server still sends", () => {
    const root = new URL("../../../../", import.meta.url);
    const source = [
      "apps/server/src/",
      "packages/contracts/src/",
      "packages/provider-core/src/",
      "packages/shared/src/",
    ]
      .flatMap((folder) =>
        NodeFS.readdirSync(new URL(folder, root), { recursive: true, encoding: "utf8" })
          .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
          .map((file) => NodeFS.readFileSync(new URL(folder + file, root), "utf8")),
      )
      .join("\n")
      .replaceAll("\\", "")
      .replace(/["`]\s*\+\s*["`]/g, "");
    // Some are sent without their full stop, followed by a reason.
    const gone = Object.keys(SERVER_SENTENCES).filter(
      (sentence) => !source.includes(sentence.replace(/\.$/, "")),
    );
    expect(gone).toEqual([]);
  });

  it("lets marked text an error carries win over the table", () => {
    const error = Object.assign(new TerminalCwdNotFoundError({ cwd: "/work" }), {
      i18nMessage: ["Its own words."],
    });
    expect(errorDisplayMessage(error)).toBe("Its own words.");
  });
});
