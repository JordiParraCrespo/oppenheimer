---
"@oppenheimer/runner": patch
---

A session being created when the runner restarts is no longer lost. The runner
saves the create before it starts, so Restart, or the create sent again,
finishes it with its first task and attached files, and takes over the
terminal the first attempt left. Closing a session the runner has no record of
now ends its agent if it is still running, and answers the console, which was
refused before. On a host in another language git's errors are read correctly,
so a session on an empty repository starts there too. Reading a session's
changes no longer takes the lock the agent's own `git commit` needs. A create
whose attached file could not be fetched says so, instead of "context
canceled".
