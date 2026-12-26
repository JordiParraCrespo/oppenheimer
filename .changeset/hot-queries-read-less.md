---
"@oppenheimer/api": patch
"@oppenheimer/backend-ddd": minor
---

The API's hottest reads and writes ask Postgres for less: a bot's last context and provider, a host's free slots, a session's latest turn and title, a chat list and an MCP token refresh read a few pages instead of a whole history, and sweeps, the schedule tick, automation edits and WhatsApp chat routes write in one statement each. A change of who answers several WhatsApp chats now lands whole or not at all. `OutboxService.stageJobs` stages many jobs in bounded inserts.
