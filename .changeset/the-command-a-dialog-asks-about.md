---
"@oppenheimer/runner": patch
---

The runner tells a bot the command a Claude Code permission dialog asks about as Claude Code's transcript has it, and reads it off the dialogs current releases draw where the transcript does not say. It used to read nothing or only the folder, so a bot answering for its sessions did not see what it approved. A command that cannot be read for sure is marked, and goes to the person.
