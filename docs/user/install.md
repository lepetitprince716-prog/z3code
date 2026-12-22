# Install and run z3code

Build from a checkout of this repository. Use the Node.js and pnpm versions in [package.json](../../package.json). You'll also need Git and a recent browser. If a dependency needs to compile a native module, install your platform's C/C++ build tools and Python 3.

```sh
pnpm install --frozen-lockfile
pnpm exec vp run build
node apps/server/dist/bin.mjs
```

The last command starts the server and opens the web app. Leave the terminal running. If the browser doesn't open, use the pairing link printed at startup. Treat the link like a password. If it expires, run `node apps/server/dist/bin.mjs pair` in another terminal.

In this guide, `z3code` means `node apps/server/dist/bin.mjs` from the repository root, or the equivalent command if you put it on your path.

## Start a conversation

1. Install an agent CLI and sign in from a terminal on the workstation that will run it. You can also start without an agent.
2. Open **Settings → Providers**. Check the CLI's status or set its executable path if it isn't on the server's path.
3. Add a project folder. Choose a model and review its permission mode before you send the first message. **Supervised** lets you review actions as the agent works.

The first line of your message gives the thread its title. You can rename it at any time.

## Choose where it runs

- `z3code serve` starts without opening a browser. `z3code pair` prints another pairing link.
- `z3code serve --lan` accepts connections from other devices on your network. See [z3connect](./remote-access.md) before enabling it.
- `z3code --base-dir <directory>` keeps state in that directory instead of `~/.z3code`. Use the same option for commands that talk to that server, or set `Z3CODE_HOME`. Project files stay in your working directories.

If your browser offers **Install** or **Open as window**, use it to give z3code [its own window](./app-window.md). The server still runs in the terminal.

## Update or stop

Stop the server with Ctrl+C, update your checkout and repeat the install and build commands. Before upgrading, back up the data directory with the server stopped. Back up your project folders separately. [Jobs](./sessions.md) can keep running when the server stops.
