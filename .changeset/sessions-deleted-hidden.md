---
'@oppenheimer/frontend-consumer': minor
'@oppenheimer/web': patch
'@oppenheimer/translations': patch
---

The sessions sidebar no longer shows deleted sessions: the folded Deleted section is removed, with `useClosedSessions` and `SessionsService.findClosedPage`, which only it used. The sidebar's search runs over the open sessions, and its empty line is "No sessions match" again. `GET /v1/sessions` keeps `resolved=true` and `q`.
