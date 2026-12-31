---
'@oppenheimer/api': patch
---

A session with a repository answers `updatedAt` as the moment it last changed.
Before, every read answered the moment of the read. Renaming, stopping,
restarting, closing, hiding or acknowledging the report of a session that was
deleted meanwhile now answers `SESSIONS_001` (404) instead of a server error. A
prompt sent to a session as it is stopped is refused instead of typed to nobody.
One session deleted while the browser extension reports no longer drops the rest
of its report. A task edited and moved in one request has every change
logged under the project it moved to, which is where Analytics counts it. The wait for a cloud session's reply no longer changes
with the server's clock. The API reference names more of the failures a
request can meet: a cursor from another list, the rate limit, an archived or
deleted project.
