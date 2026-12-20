---
'@oppenheimer/api': minor
'@oppenheimer/shared': minor
'@oppenheimer/api-client': minor
'@oppenheimer/frontend-consumer': minor
'@oppenheimer/web': minor
'@oppenheimer/translations': patch
---

Analytics' Sessions tab counts every session in the range, not the 500 most recently active, and pages its table on the API: `GET /v1/analytics/sessions/breakdown` answers one page of sessions, tasks or projects and their total, and `GET /v1/analytics/sessions` no longer sends the lists or `truncated`.
