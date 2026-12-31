---
"@oppenheimer/api": minor
"@oppenheimer/web": minor
"@oppenheimer/shared": minor
"@oppenheimer/api-client": minor
"@oppenheimer/frontend-consumer": minor
"@oppenheimer/api-contracts": patch
---

A line of a bot's `MEMORY.md` stays where it was put when the file is opened
again. `PATCH /bots/{id}/memory` takes `after`, the line that a new or moved
one stands under, and `GET /bots/{id}/memory/page` takes `order=placed` to read
the facts as the document shows them; without it they come newest first, as
before. What the bot learns goes on top, and a tidy-up leaves a line it did not
change as it was, its id included. The bot's Memory settings follow the same
order.
