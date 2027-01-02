---
"@oppenheimer/api": minor
"@oppenheimer/web": minor
"@oppenheimer/shared": minor
"@oppenheimer/api-client": minor
"@oppenheimer/api-contracts": minor
"@oppenheimer/frontend-consumer": minor
"@oppenheimer/frontend-web": minor
---

A bot's skills are files beside its chat: open one from the panel's Files tab,
change it as one text with its name and what it is for on top, or write a new
one. Who may run it, archiving and deleting are in the file's menu. A skill now
has a `revision`, and `PATCH /bots/{id}/skills/{skillId}` takes the
`baseRevision` a change was written on: over a newer one it answers
`BOTS_058`, so a save from the file never replaces words you have not read. An
accent in a skill's name is dropped, where it was a hyphen before. The panel lists
every skill in use, not the first six.
