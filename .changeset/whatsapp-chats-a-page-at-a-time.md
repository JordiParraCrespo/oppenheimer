---
"@oppenheimer/shared": minor
"@oppenheimer/api": minor
"@oppenheimer/api-client": minor
"@oppenheimer/frontend-consumer": minor
"@oppenheimer/web": minor
"@oppenheimer/translations": minor
---

A WhatsApp number's chats are read a page at a time:
`GET /v1/whatsapp/accounts/:id/chats` takes `tab`, `by`, `q`, `page` and
`limit` (25 unless asked, 100 at most) and answers `{ data, meta }`, with the
total and the counts the list draws in `meta.facets`. The chats are merged,
searched and ordered in Postgres, so a number with more than 1,000 chats lists
and routes every one of them; the reader's own chat is a row of the page
(`isOwner`). Routing reads the chats it names by id. Settings → WhatsApp draws
the API's page and counts, keeps the page on screen while the next loads, and
offers Clear search and filter when nothing matches; a bot's Gateways lists the
first 100 groups and people it answers with how many more, and Add chats
searches the API. `WHATSAPP_CHAT_ROUTES_MAX` is gone.
