---
"@oppenheimer/api": minor
"@oppenheimer/web": minor
"@oppenheimer/shared": minor
"@oppenheimer/api-client": minor
"@oppenheimer/frontend-consumer": minor
"@oppenheimer/design-system-web": minor
"@oppenheimer/translations": minor
---

A bot's memory is edited beside its chat as `MEMORY.md`, one document with a
fact a line, in what it always keeps in mind and what it noted along the way,
each with who wrote it and when. A line changed, added or taken out changes that
fact alone, all of them in one save (`PATCH /bots/{id}/memory`), which is
refused with `BOTS_057` when the bot changed one of the same facts meanwhile;
the person then picks whose words stay. What was typed is kept on the device
until it is saved. Learning, tidying and forgetting everything are in the
file's menu. Bold and italic over code written on two lines take the words
after it too.
