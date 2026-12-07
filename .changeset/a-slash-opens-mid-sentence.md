---
"@oppenheimer/web": minor
"@oppenheimer/frontend-web": minor
---

The session chat's `/` menu opens on a command typed anywhere in the draft,
after a space (`Buddy version 30 /full`), not only at its start: the
project's skills and commands that match, picked into place at the caret
with Tab (Enter still sends there, since a `/word` may be a path).
Claude Code's own commands stay offered only at the start, where they run.
The kit's `useFieldCaret` reads a composer's caret for any menu over it.
