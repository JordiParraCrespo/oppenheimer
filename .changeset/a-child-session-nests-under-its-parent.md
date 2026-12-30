---
"@oppenheimer/api": minor
"@oppenheimer/runner": minor
"@oppenheimer/shared": minor
"@oppenheimer/web": minor
"@oppenheimer/frontend-consumer": minor
"@oppenheimer/design-system-web": minor
"@oppenheimer/translations": minor
---

A session's agent can start a child the console lists under it. `runner
sessions run` from inside a session now asks the control plane for the child
(`session.spawn`, answered by `session.spawned`); the control plane makes its
row with `parentSessionId` on the parent's host, project, owner and
permission, and refuses a tree deeper than 3 (SESSIONS_065) or a ninth running
child (SESSIONS_066), which the agent reads as SESS_026. Without a link the
child is made on the host alone, as before. The sidebar draws children under
their parent, with a chevron that folds them away; a folded parent wears the
amber dot while a child waits on you.
