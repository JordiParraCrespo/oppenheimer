---
"@oppenheimer/web": patch
"@oppenheimer/translations": patch
---

A session chat's finished turn no longer says "Worked for 0s". When the agent's
log gives no time, an answer with nothing behind it has no such line, and a turn
with work to open says "Worked". The arrow is there only when it opens something.
