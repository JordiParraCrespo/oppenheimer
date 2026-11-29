---
"@oppenheimer/api": patch
---

A comment or review by one of a session owner's own GitHub accounts no longer
wakes their sessions that watch the pull request: the agent posts through `gh`
as that account, so it was waking itself on its own comments. Matched on
GitHub's user id, which inbound events now keep (`inbound_event.actorId`), so a
renamed login neither brings the loop back nor silences whoever takes the old
name.
