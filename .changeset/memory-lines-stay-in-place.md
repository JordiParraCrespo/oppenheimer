---
"@oppenheimer/api": minor
"@oppenheimer/web": minor
"@oppenheimer/shared": minor
"@oppenheimer/api-client": minor
"@oppenheimer/frontend-consumer": minor
---

A line of a bot's `MEMORY.md` stays where it was put when the file is opened
again. `PATCH /bots/{id}/memory` takes `after`, the line that a new or moved
one stands under, and `GET /bots/{id}/memory/page` takes `order=placed` to read
the facts as the document shows them; without it they come newest first, as
before. What the bot learns goes on top.
