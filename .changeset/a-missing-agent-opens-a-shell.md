---
"@oppenheimer/runner": minor
"@oppenheimer/shared": patch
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
