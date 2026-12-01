---
"@oppenheimer/api": minor
"@oppenheimer/runner": minor
---

Bots: `start_cloud_session` and each entry of `start_cloud_sessions` take
Claude Code's `model`, `effort` and `permission`, and any cloud's
`base_branch`, so a batch launches what single starts would. Full access
always asks the owner. The runner passes a Claude Code cloud start's model,
effort and permission mode to `claude --cloud`; it had dropped them, for the
console's cloud starts too.
