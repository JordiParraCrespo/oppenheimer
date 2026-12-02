---
"@oppenheimer/api": minor
---

A bot can send images to another bot: `message_bot` and `ask_bot` take
`image_ids`, up to four images of the asking turn's own chat (a WhatsApp
photo included). The receiving bot gets copies of its own on the message
that opens its turn, sees them on that turn, and can look again or mail them
later. An id that is no image of that chat, or a file that cannot be read,
refuses the message, unsent.
