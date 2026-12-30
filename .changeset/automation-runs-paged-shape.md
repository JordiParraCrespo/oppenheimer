---
"@oppenheimer/api": minor
"@oppenheimer/shared": minor
"@oppenheimer/api-client": minor
"@oppenheimer/frontend-consumer": patch
---

`GET /v1/automation-runs` answers `{ data, meta: { total, page, limit,
totalPages }, counts }`, the shape `GET /v1/automations` answers, in place of
`{ items, total, page, limit, counts }`. Every list on `paginationSchema`, and
the runs list, refuse a `page` past `PAGINATION.MAX_PAGE` (1,000,000) as a 400
instead of handing Postgres an `OFFSET` it cannot read.
