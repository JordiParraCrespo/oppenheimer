---
"@oppenheimer/runner": minor
"@oppenheimer/shared": patch
---

A session whose agent CLI is not on the host no longer dies at launch. Its
window says the agent is missing and how to install it (`oppenheimer-runner
agents install <name>` for an agent the runner installs on this platform) and opens the person's
shell in the session's folder; once it is installed, `exit` there starts the
agent with the session's own launch, its first task included. The same holds
for a restart and for an agent opened in another window.
