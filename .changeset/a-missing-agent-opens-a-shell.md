---
"@oppenheimer/runner": minor
"@oppenheimer/shared": patch
"@oppenheimer/web": minor
"@oppenheimer/api": patch
"@oppenheimer/frontend-consumer": minor
---

A session whose agent CLI is not on the host no longer dies at launch. Its
agent's window says the agent is missing and how to install it
(`oppenheimer-runner agents install <name>` for an agent the runner installs
on this platform), and a terminal opens beside it in the session's folder.
Once the agent is installed (`runner agents ready` says so, which waits for
an install or an update to finish), the window starts it with the session's
own launch, its first task included. The window itself never holds a shell, so a
prompt or a bot's message typed there is never run as a command. The same
holds for a restart and for an agent opened in another window.

The runner lists such a window with `agentMissing` and its install command,
and the console draws it in place of the agent's terminal: what is missing,
**Install** (which runs the command in a terminal of the side pane) and
**Open terminal**, the command to copy, and a line that says the agent starts
on its own. It gives way to the agent within seconds of the install. A window
listing or a runner restart no longer forgets that a window is waiting, and
the waiting window reaches the runner through its stable link, so an update
in the meantime does not strand it.
