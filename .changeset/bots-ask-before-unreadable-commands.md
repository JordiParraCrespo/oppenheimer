---
"@oppenheimer/api": patch
---

A bot no longer approves on its own a command in one of its sessions that throws work away (`git restore .`, `git stash drop`, `find … -exec rm`) or that cannot be read for what it does (a download piped into a shell, code passed inline to an interpreter, something run right after a download, a command whose start or end was cut off). It goes to the person.

A command whose text did not reach the bot at all goes to the person too.
