---
"@oppenheimer/api": patch
---

A comment or review under a session owner's own GitHub login no longer wakes
their sessions that watch the pull request. The agent posts through `gh` with
that login, so it was waking itself on its own comments.
