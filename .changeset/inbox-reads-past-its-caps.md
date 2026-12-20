---
'@oppenheimer/api': minor
'@oppenheimer/shared': minor
'@oppenheimer/api-client': minor
'@oppenheimer/frontend-consumer': minor
'@oppenheimer/translations': patch
---

The Inbox reads past its caps: `POST /v1/inbox/marks/lookup` answers the marks on up to 200 item keys, so the console no longer loses a done mark once 1000 newer marks exist; `GET /v1/inbox/reports` is paged by `limit` and `cursor` and answers `{ data, meta: { limit, nextCursor } }` (a breaking change for a caller that read the bare list); pending bot approvals and bot notices are read without the cap of 100; and the Inbox walks every failed run of the last 24 hours. `POST /v1/inbox/marks/batch` answers the marks on its selection.
