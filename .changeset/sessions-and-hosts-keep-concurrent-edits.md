---
"@oppenheimer/api": patch
---

Revoking or replacing a pairing token while a machine redeems it no longer
erases which host it paired, so that machine's retried registration still
answers its host. Editing who a session is shared with writes only the people:
it no longer brings back a share stopped at that moment, or undoes a narrowing
of its access. Sharing answers `SESSIONS_021`, not a 500, when the share is
stopped before the answer. Removing a host and waking the sessions that watch a
pull request read them 500 at a time.
