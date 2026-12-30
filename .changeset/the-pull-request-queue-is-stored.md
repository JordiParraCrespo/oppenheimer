---
"@oppenheimer/api": minor
"@oppenheimer/shared": minor
"@oppenheimer/api-client": minor
"@oppenheimer/frontend-consumer": minor
"@oppenheimer/web": minor
"@oppenheimer/translations": minor
---

The pull request queue is stored and paged in SQL. The open pull requests of
the watched repositories are kept per workspace, current through GitHub's
webhooks and a reconciling read every 5 minutes and on watch. `GET /v1/pulls`
answers `{ data, meta }` a page at a time (`scope`, `lane`, `q`, `page`,
`limit`), with each scope's and lane's count, a literal search, `syncedAt`,
and `syncing` while a repository has not been read whole, in place of
`items` and `filling`. The Inbox walks every page and says when the queue is
still being read.
