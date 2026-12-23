# Install and run z3code

You'll need Git and a recent browser. Portable archives include Node.js. To use an agent, install its CLI and sign in on the machine where it will run. You can try the terminal without an agent.

## Download and verify

On this repository's GitHub page, open **Releases**. Under **Assets**, download the `.tar.gz` for your system and its matching `.tar.gz.sha256` file into the same folder. GitHub's **Source code** archives don't include a runtime. If there's no archive for your platform, [build from source](#build-from-source).

Run the commands from your download folder. Use the version and platform in the actual filename. **Stop if the checksum doesn't match.** A checksum detects a damaged download; it doesn't authenticate the publisher.

### Mac with Apple silicon

```sh
name=z3code-v0.2.0-darwin-arm64
shasum -a 256 -c "$name.tar.gz.sha256" &&
  { xattr -d com.apple.quarantine "$name.tar.gz" 2>/dev/null || true; } &&
  tar -xzf "$name.tar.gz" &&
  cd "$name" && ./z3code serve
```

The archive isn't notarized by Apple. Browsers mark downloads as quarantined, `tar` copies the mark to every extracted file, and macOS may then block the programs inside. The `xattr` line removes the mark from the archive after its checksum has passed. If you already extracted a marked archive, delete that folder and extract it again.

### Linux with glibc

For a 64-bit Arm machine use `linux-arm64` in place of `linux-x64`.

```sh
name=z3code-v0.2.0-linux-x64
sha256sum -c "$name.tar.gz.sha256" &&
  tar -xzf "$name.tar.gz" &&
  cd "$name" && ./z3code serve
```

### Windows x64 (experimental)

Use PowerShell. Windows isn't a supported host for workstation links, background jobs or process management.

```powershell
$name = 'z3code-v0.2.0-win32-x64'
$expected = ((Get-Content "$name.tar.gz.sha256" -Raw) -split '\s+')[0]
if ((Get-FileHash "$name.tar.gz" -Algorithm SHA256).Hash -eq $expected) {
    tar -xzf "$name.tar.gz"
    if ($LASTEXITCODE -ne 0) { throw 'Extraction failed' }
    Set-Location $name
    .\z3code.cmd serve
} else { throw 'Checksum mismatch' }
```

## Build from source

Use the Node.js and pnpm versions in [package.json](../../package.json). If a dependency needs to compile a native module, install your platform's C/C++ build tools and Python 3. From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm exec vp run build
node apps/server/dist/bin.mjs serve
```

## Start a conversation

Leave the terminal running and open the **Pairing URL** it prints in your browser. Treat the link like a password. It works once. Opened again in a browser that is already paired, it just opens z3code. If it expires, run `z3code pair` in a second terminal.

In this guide, `z3code` means `./z3code` or `.\z3code.cmd` from the extracted folder. For a source build use `node apps/server/dist/bin.mjs` from the repository root.

1. Open **Settings → Providers**. Check the CLI's status or set its executable path if it isn't on the server's path.
2. Add a project folder. Choose a model and review its permission mode before you send the first message. **Supervised** lets you review actions as the agent works.

The first line of your message gives the thread its title. You can rename it at any time.

## Choose where it runs

- `z3code serve` starts without adding the current folder as a project. To open an existing project and launch your browser, use `z3code <project-directory>` instead.
- `z3code serve --lan` accepts connections from other devices on your network. See [z3connect](./remote-access.md) before enabling it.
- `z3code serve --base-dir <directory>` keeps state in that directory instead of `~/.z3code`. Use the same option for commands that talk to that server, or set `Z3CODE_HOME`. Project files stay in your working directories.

If your browser offers **Install** or **Open as window**, use it to give z3code [its own window](./app-window.md). The server still runs in the terminal.

## Update or stop

1. Check [Jobs](./sessions.md) and finish or stop any that could change your files. They can keep running after the server stops. Press Ctrl+C in the server terminal.
2. With the server stopped, copy the entire data directory (`~/.z3code`, or your `--base-dir` or `Z3CODE_HOME` directory) to a private backup. It contains connection keys. Back up project folders separately.
3. Keep the old build. Verify and extract the new archive into a **new** folder. For a source build, keep the old revision and repeat the build steps in a fresh checkout.
4. Start the new build with the same data directory. Reopen a thread and check its history. To test on a copy first, use `z3code serve --base-dir <copy>` with a second copy, not your backup. It still points to the same project folders.

### Roll back

Stop the new server. Move its data directory aside, restore the pre-upgrade backup to the original path and run the old build. Don't point old software at a database the new version has opened. New conversations and settings won't appear in the restored copy. Rolling back the server doesn't undo edits in your projects.
