---
"@oppenheimer/web": minor
"@oppenheimer/design-system-web": minor
"@oppenheimer/translations": minor
"@oppenheimer/frontend-consumer": minor
"@oppenheimer/frontend-web": minor
"@oppenheimer/api": patch
---

Artifacts' gallery narrows and deletes in place: a filter row (search over
titles, Bot, Kind, Sharing, Clear) kept in the address, a Delete on each
card's hover, asked first, and a checkbox per card with a selection bar that
deletes the picked cards. `ArtifactCard` takes `select`, `selected`,
`selecting` and `action`.
`useDeleteArtifactInBatch` deletes one of a bulk delete without reading the
list after each, and `DELETE /v1/artifacts/:id` takes 250 a minute, so a
workspace's 200 fit in one go.
`BulkDeleteBar` and `useMultiSelection`'s `check` and `clickCard` are the bulk
selection Projects and Artifacts share; the bar's labels are `common.selection`.
