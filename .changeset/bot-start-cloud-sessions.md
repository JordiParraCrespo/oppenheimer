---
"@oppenheimer/api": minor
"@oppenheimer/backend-agents": minor
---

Bots: `start_cloud_sessions` starts 2 to 10 cloud sessions on one approval
card. Every entry is checked before the card; on a yes the starts run side by
side, five at a time, and the answer has one line per session with its link.
The Claude engine now serves a bot's read-only tools with MCP's
`readOnlyHint`, so Claude Code may run a turn's lookups at once.
