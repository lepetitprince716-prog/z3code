# Open z3code in its own window

z3code's page can be installed as a browser app. It then opens in a window of its own, without tabs or an address bar, and has its own icon in the Dock or taskbar. Nothing else changes. The window shows the same page from the same server.

## Install

Open z3code at the address the server printed. Chrome and Edge offer installation only on a loopback address, such as `http://127.0.0.1:3737`, or over HTTPS.

- **Chrome or Edge**: select the install icon in the address bar, or open the browser menu and choose the command that installs the page as an app.
- **Safari on macOS**: choose **File → Add to Dock**.

If your browser has no install command, keep z3code in a pinned tab instead.

## Keep the address the same

The installed window opens the address it was installed from. When you start the server without `--port`, it uses 3737 if that port is free and another port otherwise, and the window then opens an address nothing answers on. Pass the same port every time to avoid that:

```sh
z3code serve --port 3737
```

Each address is a separate app to the browser. If you [run several servers](./cli.md#run-a-server), install each one from its own address.

## Start and stop

The window is only a view. Start the server in a terminal first. Closing the window leaves the server, its agents and its [jobs](./sessions.md) running, and opening it again reconnects. Stop the server with Ctrl+C in its terminal.

There is no offline mode. With the server stopped, the window shows the browser's connection error.

## If the window asks you to pair

Some browsers keep an installed app's data apart from their tabs. If the window shows **Pair with this workstation**, run `z3code pair` on the workstation and paste the code or the whole link it prints as **Pairing code**. Treat both like a password.

## Remove it

Uninstall the app from its own window menu or remove it the way your system removes any app. This deletes only the browser's copy of the page. The server and its data under `~/.z3code` are untouched.
