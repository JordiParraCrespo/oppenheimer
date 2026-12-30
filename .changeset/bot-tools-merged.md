---
"@oppenheimer/api": minor
"@oppenheimer/frontend-consumer": patch
"@oppenheimer/web": patch
---

A bot's tools that did one thing two ways are one, each named for its area: `sessions_start` (cloud by default, `where: host` for a host, `task_id` to link a plan task), `sessions_list` (a `query` searches), `sessions_read` (`from: transcript | log`), `mail_send` (`draft_id` sends a draft) and `plan_watch` / `plan_unwatch` (`scope: project | milestone`). Settings, grants, waiting cards and the ledger stored under the old names keep working, and the chat words a bot's area-first tools verb first.
