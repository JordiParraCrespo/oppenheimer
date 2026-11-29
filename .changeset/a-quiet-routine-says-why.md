---
"@oppenheimer/shared": minor
"@oppenheimer/api": minor
"@oppenheimer/api-client": minor
"@oppenheimer/frontend-consumer": minor
"@oppenheimer/design-system-web": minor
"@oppenheimer/translations": minor
"@oppenheimer/web": minor
---

A routine's card says why it was quiet: how the Gmail account it waits on is
doing, and how each recent run ended, apart from each other.

- `@oppenheimer/api`: the minute's mail poll keeps one `gmail_watch_check`
  row per watched account (last good read, last failure and why, last history
  reset) and a Gmail connection answers its `watch` state; a bot's routines
  answer `recentRuns`, skips included, each with its `report` (`quiet` or
  `replied`) and its Inbox `notice` (`sent` or `failed`), read from what the
  turn kept.
- `@oppenheimer/shared`: `ROUTINE_RUN_REPORTS`, `ROUTINE_NOTICE_OUTCOMES`,
  `GMAIL_WATCH_STATES` and `GMAIL_WATCH_FAILURES`.
- `@oppenheimer/design-system-web`: `RoutineCard` takes `details`.
- `@oppenheimer/web`: the Routines tab draws the account's health and the
  recent runs under each card.
