---
'@oppenheimer/shared': minor
'@oppenheimer/frontend-core': patch
'@oppenheimer/cli': patch
---

One walk of a paged list: `walkPages` in `@oppenheimer/shared/paging` reads
page by page up to a bound, keeps each item once by its key, throws when the
first page fails and keeps what it read when a later one fails, saying why it
stopped (`{ reason: 'bound' }` or `{ reason: 'failed', cause }`). The
console's `walkPages` in `@oppenheimer/frontend-core` is that walk with the
stop said as an `AppError`, and `opp tasks list` is a caller of it, with the
console's bound (`TASK_WALK_PAGES_MAX`, now in `@oppenheimer/shared`); it also
ends at a cursor it already sent instead of reading it again.
