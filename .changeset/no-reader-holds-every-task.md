---
'@oppenheimer/api': minor
'@oppenheimer/shared': minor
'@oppenheimer/api-client': minor
'@oppenheimer/frontend-consumer': minor
'@oppenheimer/translations': minor
'@oppenheimer/web': minor
'@oppenheimer/mobile': minor
'@oppenheimer/cli': minor
'@oppenheimer/mcp': minor
---

No reader holds the whole task list. `GET /v1/tasks` answers one page in
board order, `{ data, meta: { total, limit, nextCursor } }` (50 unless asked,
200 at most), by a keyset cursor on `(status, rank)` that refuses one it did
not issue, and narrows in SQL by `projectId`, `milestoneId`, `sessionId`,
`dueFrom`/`dueTo`, `status` (a comma list), `blocked`, `awaitingTriage` and a
To do day (`todoDay`, `today`, `timeZone`), served by two new partial indexes.
`GET /v1/plan/breakdown` counts the tasks in all and per project and
milestone. The console's filter counts and milestones timeline read the
breakdown; To do, its counts and Add tasks read the day; the Calendar its
window; the Inbox the tasks awaiting triage; a project's page its blocked and
in-progress tasks; the task dialog and Start session the one task. A walk
stops at 2,000 tasks, and a page that fails or that bound is said above what
was read (`TASKS_CLIENT_013`); the Calendar now says when its tasks failed to
load instead of drawing none. The phone's board reads its columns a page at a
time with Load more, its task screen the one task. `opp tasks list` walks the
pages and says when it stopped short; `list_tasks` takes `status`, `cursor`
and `limit`.
