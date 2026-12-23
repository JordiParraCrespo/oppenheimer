---
"@oppenheimer/shared": minor
"@oppenheimer/api": minor
"@oppenheimer/runner": minor
---

Analytics no longer counts a forked Codex conversation's history twice.

- `@oppenheimer/runner`: a fork, or a subagent given its parent's history,
  reports only its own tokens, tool calls and plan readings, and the tokens
  Codex wrote to its cache are reported apart from plain input.
- `@oppenheimer/shared`: `usage.reported` says how it was counted
  (`counting`, 1 when absent).
- `@oppenheimer/api`: a bucket counted a newer way replaces the stored one,
  so open sessions are corrected once their runner updates.
