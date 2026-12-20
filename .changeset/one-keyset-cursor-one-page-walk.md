---
'@oppenheimer/backend-ddd': minor
'@oppenheimer/frontend-core': minor
'@oppenheimer/api': patch
---

`keysetCursorOf(allowed, label)` in `@oppenheimer/backend-ddd` is a list's keyset cursor (`{ s, k, i }`, a uuid id, scoped by a sort or a status) with its two 400s; the sessions list and the Inbox reports use it, and a cursor issued for another scope now reads "`cursor` was issued for sort `name`; this request asks for sort `recent`" on both. `walkPages` in `@oppenheimer/frontend-core` walks a paged list up to a bound: the first page failing throws, a later one keeps what was read and says it stopped short, a repeated cursor ends the walk.
