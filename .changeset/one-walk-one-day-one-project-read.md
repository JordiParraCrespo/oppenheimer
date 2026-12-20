---
'@oppenheimer/shared': minor
'@oppenheimer/frontend-core': patch
'@oppenheimer/cli': patch
'@oppenheimer/api': minor
'@oppenheimer/api-client': minor
'@oppenheimer/frontend-consumer': patch
'@oppenheimer/web': patch
---

One walk of a paged list: `walkPages` in `@oppenheimer/shared/paging` reads
page by page up to a bound, keeps each item once by its key, throws when the
first page fails and keeps what it read when a later one fails, saying why it
stopped (`{ reason: 'bound' }` or `{ reason: 'failed', cause }`). The
console's `walkPages` in `@oppenheimer/frontend-core` is that walk with the
stop said as an `AppError`, and `opp tasks list` is a caller of it, with the
console's bound (`TASK_WALK_PAGES_MAX`, now in `@oppenheimer/shared`); it also
ends at a cursor it already sent instead of reading it again.

One rule for which tasks are on a To do day: `todoReasonsOf` in
`@oppenheimer/shared/plan` says why a task is on a day (its own, carried, or
overdue, done that day read in the reader's zone, never when taken off To
do). The console orders and narrows the day by it, and `GET /v1/tasks?todoDay=`
answers exactly the tasks it gives a reason, held to it case by case against
Postgres.

One read for a project's page: `GET /v1/tasks` takes `blockedOrDoing`
(`true` for the tasks waiting on a person or in progress, `false` for the
rest), and the page walks it once and splits what it answers into Needs
input and In progress, where it walked twice and merged the two.
