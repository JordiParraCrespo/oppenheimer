---
'@oppenheimer/api': patch
---

A session with a repository answers `updatedAt` as the moment it last changed.
Before, every read answered the moment of the read. A message sent to a session
that was deleted meanwhile now answers `SESSIONS_001` (404) instead of a server
error, and the API reference names more of the failures a request can meet: a
cursor from another list, the rate limit, an archived or deleted project.
