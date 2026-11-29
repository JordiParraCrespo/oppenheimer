---
"@oppenheimer/shared": minor
"@oppenheimer/api": minor
"@oppenheimer/api-client": minor
"@oppenheimer/translations": patch
---

A bot's promise to check back is a kept follow-up (#1150): stored, read and
cancelled, its checks going on without the bot calling again.

- `@oppenheimer/shared`: `BOT_FOLLOW_UP_STATUSES`, `BOT_FOLLOW_UP_OUTCOMES`,
  `BOT_FOLLOW_UP_NOTIFY` and their limits; a `check_back` event may say
  `ended: 'expired'`.
- `@oppenheimer/api`: the `bot_follow_up` table; `check_back` takes a
  condition, a deadline and when the person hears, and reuses an active
  follow-up of the same condition; the new tools `report_check`,
  `list_follow_ups` and `cancel_follow_up`; `GET /v1/bots/:id/follow-ups`
  and `POST /v1/bots/:id/follow-ups/:followUpId/cancel`; `BOTS_051`.
- `@oppenheimer/api-client`: `findBotFollowUps` and `cancelBotFollowUp`.
- `@oppenheimer/translations`: the `BOTS_051` message.
