---
"@oppenheimer/shared": patch
"@oppenheimer/frontend-consumer": patch
"@oppenheimer/web": patch
---

A message sent from an Antigravity session's chat reaches agy again. agy reads
an Enter that comes within 10 ms of typed keys as a newline inside a paste, and
the relay and the network could hand the chat's words and its Enter over
together, so the message sat in agy's prompt unsent. The chat now sends every
message to agy as a bracketed paste, a single line too, as the runner already
does (`input.bracketed` in the agent catalog, read through `bracketedOf`).
