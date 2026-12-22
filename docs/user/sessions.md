# Keep a job running without keeping the agent awake

If a command needs to finish after you close a tab, reclaim memory or restart z3code, ask the agent to **start a job** instead of leaving the command in its session. For example:

> Start the test suite as a job. When it exits, tell me the exit code and summarize the first failure.

On macOS and Linux the agent can use `job_start`. The job runs outside the agent's process group. Open **Jobs** in the thread to view the tail of its log, refresh it or stop the job. If the log is large, the viewer shows the last 64 KiB. The agent that started the job can stop it with `job_stop`.

When a job exits, z3code delivers its exit status and log location to the thread. If the server was down, it checks again at startup. **Ended without an exit code** means z3code cannot confirm the outcome. Check the log before trying again. Jobs survive a server restart, not a machine restart.

## Free memory

Expand **Agent processes** in the thread to inspect its processes. Refresh to see current readings. A warm session is idle but still running. A hibernated session resumes on the next message. The transcript stays in the thread.

In **Settings → Maintenance**, set the idle timeout and the number of sessions to keep warm. The default idle timeout is one day. Pin a thread to protect it from automatic hibernation. Busy sessions and threads waiting for an answer stay open.

**Free memory now** shows the sessions and processes it can stop before you confirm. Hibernation stops the agent and its session processes, including servers it started. It leaves jobs running. If you need a background command to survive, start it as a job from the outset.

## Run with the lid closed on a Mac

On the Mac laptop itself, open **Settings → Maintenance → Run with the lid closed**. macOS asks for administrator approval when you change the setting. If you cancel, the existing setting stays in effect.

This changes sleep for the **whole Mac**, even after you quit z3code. Turn the switch off to restore normal sleep. Keep the Mac powered and ventilated. Don't put it in a closed bag while sleep is disabled.

If the authorization dialog is unavailable, run the corresponding command in Terminal on that Mac:

```sh
# Prevent sleep, including when the lid closes
sudo /usr/bin/pmset -a disablesleep 1

# Allow normal sleep again
sudo /usr/bin/pmset -a disablesleep 0
```

The switch reads the system setting, including changes made outside z3code. A remote client cannot change it.
