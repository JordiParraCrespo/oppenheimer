---
"@oppenheimer/api": minor
"@oppenheimer/runner": minor
---

Bots: `start_cloud_session` and each entry of `start_cloud_sessions` take
Claude Code's `model`, `effort` and `permission` (`ask` or `auto`), and any
cloud's `base_branch`, so a batch launches what single starts would. The
runner passes a Claude Code cloud start's model, effort and Auto to
`claude --cloud`; it had dropped them, for the console's cloud starts too.
Full access is never sent: Claude Code refuses a cloud session that
bypasses permissions.
