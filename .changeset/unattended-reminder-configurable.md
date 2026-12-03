---
"@oppenheimer/api": minor
"@oppenheimer/shared": minor
"@oppenheimer/web": minor
"@oppenheimer/frontend-consumer": minor
"@oppenheimer/translations": minor
"@oppenheimer/api-client": minor
---

The unattended-session Inbox reminder comes after ten minutes of quiet by
default instead of thirty, and a deployment sets the number with
`SESSION_UNATTENDED_AFTER_MINUTES` (whole minutes, 1 to 1440).

- `@oppenheimer/api`: the sessions policy takes the threshold from config;
  `SessionIdleCheckScheduledDomainEvent` carries `quietSince` and the handler
  adds the threshold; a check staged under a lower threshold is rescheduled
  for the current due time instead of past it. `GET /health/capabilities`
  serves `session_unattended_after_minutes`, and a session's `unattended`
  carries `afterMinutes`.
- `@oppenheimer/shared`: `SESSION_UNATTENDED_AFTER_MS` is removed;
  `ClientDeployment` gains `session_unattended_after_minutes`.
- `@oppenheimer/web`, `@oppenheimer/frontend-consumer`,
  `@oppenheimer/translations`: the sidebar's Idle reminder and the Inbox card
  say the configured number, with plural forms.
- `@oppenheimer/api-client`: regenerated.
