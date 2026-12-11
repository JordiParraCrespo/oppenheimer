---
"@oppenheimer/shared": patch
"@oppenheimer/frontend-consumer": patch
"@oppenheimer/web": patch
"@oppenheimer/mobile": patch
"@oppenheimer/api": patch
---

A message sent to an Antigravity session reaches agy again. agy reads an Enter
that comes within 10 ms of typed keys as a newline inside a paste, and the
relay and the network could hand a message's words and its Enter over
together, so the message sat in agy's prompt unsent. Every message to agy now
goes as a bracketed paste, a single line too: from the console's chat, the
phone's, and a prompt or wake the API types (`opp`, MCP, bots), as the runner
already did (`input.bracketed` in the agent catalog, read through
`bracketedOf`). A paste's end inside a message is dropped, so the paste ends
where the words do. The phone's chat also empties ZCode's prompt first now, as
the console's does.
