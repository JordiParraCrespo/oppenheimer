---
"@oppenheimer/api": minor
---

A session started from a task is named after the task's title (cut to the
200 UTF-16 units a session name holds, never inside an emoji), unless the request names it. The prompt stays
the title and the notes; the namer no longer guesses a title for it.
