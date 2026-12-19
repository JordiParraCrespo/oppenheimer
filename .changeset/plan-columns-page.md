---
"@oppenheimer/api": minor
"@oppenheimer/web": minor
"@oppenheimer/frontend-consumer": minor
"@oppenheimer/frontend-core": minor
"@oppenheimer/api-client": minor
"@oppenheimer/shared": minor
"@oppenheimer/translations": minor
---

The Plan board reads each column a page at a time: `GET /v1/plan/columns/:status`
answers 50 tasks of a column in board order with the column's total and a
keyset cursor, narrowed by projects and a milestone (`tasks:read`). Each
column's head shows the API's count and **Load more** after its last card reads the
next page; a page that fails keeps the cards shown and offers Try again. A move
between columns leaves and enters the columns' pages at once, both counts
moving, and goes back if refused. Done's "Show older" fold leaves the web
board, now paged like the others. `GET /v1/plan/counts` answers the board
header's counts (open, in progress, done, overdue against the reader's
`today`), which the Plan and Milestones headers, Plan's nav and the rail read
instead of the whole task list. `POST /v1/tasks/:id/move` takes
`position: 'end'` (instead of `afterTaskId`) to land a task after its column's
last task, which Move to now sends.
