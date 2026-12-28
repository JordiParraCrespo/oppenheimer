---
"@oppenheimer/api": patch
---

A bot no longer approves on its own a command in one of its sessions that throws work away (`git restore .`, `git stash drop`, `find … -exec rm`) or that cannot be read for what it does (a download piped into a shell, code passed inline to an interpreter, a command shown cut short). It goes to the person.
