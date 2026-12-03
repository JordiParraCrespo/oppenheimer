---
"@oppenheimer/api": minor
"@oppenheimer/shared": minor
"@oppenheimer/web": minor
"@oppenheimer/frontend-consumer": minor
"@oppenheimer/api-client": minor
---

Every open session that has been quiet past the threshold is unattended,
whatever its state: idle, done, blocked, stopped, failed or never ready. Only
a working agent, a close under way, a closed session and a muted one are left
out, and the mute is the API's, per person, so every browser and client
follows it.

- `@oppenheimer/api`: the quiet clock starts on a session's request, a retried
  start, its first failure and its first stop; a migration backfills it and
  stages idle checks. `PUT /v1/sessions/{id}/mute` (`sessions:write`) mutes or
  unmutes a session for the caller, kept in `session_mute`; a session's
  response carries `muted`, and a muted one has `unattended: null`.
- `@oppenheimer/shared`: `setSessionMuteSchema`.
- `@oppenheimer/frontend-consumer`, `@oppenheimer/web`: the row menu and the
  selection bar mute through the API (`useSetSessionsMuted`); the mutes a
  browser kept in localStorage are handed to the API once
  (`useAdoptDeviceMutes`). Done on a session's "waiting on you" item no
  longer hides its reminder.
- `@oppenheimer/api-client`: regenerated.
