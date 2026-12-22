# Frequently asked questions

## Do I need another account?

No. Sign in with the [agent CLI](./README.md#agents) you plan to use. The browser pairs with your workstation. The agent can still use a subscription or incur charges from its provider.

## Why hasn't z3code found my CLI?

Open **Settings → Providers** and check it on the workstation running the project. If the server's path differs from your terminal's, set the executable path in the provider instance. A successful version check doesn't establish that the account can run a particular model.

## Can I close the browser?

Yes. The server owns the session. Reopening the page reconnects to it. To keep a command running when an idle agent stops or the server restarts, make it a [job](./sessions.md).

## Where is my code?

On the workstation you chose. Use your editor or the [terminal](./terminal.md) there. [Sending a task](./remote-access.md#send-work) does not copy the repository to another workstation. Give the recipient a brief and a reference it can access.

## Why can't I add a workstation?

Start the main page on loopback or over HTTPS. Make sure your browser can reach the other workstation's address, and use a fresh [pairing link](./remote-access.md). A link created for one browser is not a password to reuse on another.

## Does z3code connect to a model provider on startup?

No. The agent CLI connects when you run a session. Optional text generation, translation, diagnostic export and workstation links use destinations you configure. Review them in [Settings → Network](./network.md). See [Privacy](../../PRIVACY.md).
