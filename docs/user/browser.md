# Let an agent use a browser

Install [ego lite](https://github.com/citrolabs/ego-lite) on the workstation running the agent. Make sure its `ego-browser` command is on the server's path. Check availability in **Settings → General**. z3code does not install a browser or download browser binaries.

Ask the agent to open a page, inspect it and return a screenshot. For example:

> Open the local preview in ego lite. Fill in the sample form, take a screenshot and let me review it before submitting.

Each thread has its own task space in ego lite. Open **Browser → Show pages in ego lite** in the thread to see the current pages. Refresh the list after navigating in ego lite. A screenshot returned to the conversation can be opened there.

## Take over and continue

When a page needs your attention, ask the agent to hand it over, or take control in ego lite. Complete the step in the browser. When you're ready for the agent to resume, select **Continue** in the thread. That sends the agent a message. It doesn't click anything on the page for you.

A task space keeps its pages between calls. It doesn't preserve JavaScript variables between scripts. The agent can look up the browser API with `browser_guide` and run a script with `browser`.

Browsing uses ego lite's profile and network access. A page open in your regular browser isn't automatically part of a thread.
