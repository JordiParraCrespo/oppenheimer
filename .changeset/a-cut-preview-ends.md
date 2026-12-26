---
"@oppenheimer/api": patch
---

A preview no longer loads forever when its host goes away while a page or a
file is being sent: the browser's connection is cut too. A preview request for
`//` is answered like any other path, no longer with a 502 and a logged error.
