---
"@oppenheimer/shared": minor
"@oppenheimer/api": minor
"@oppenheimer/runner": minor
---

The runner meters what every session's agent spends, read off its own
transcript whether or not anyone is attached, and the API keeps it.

- `@oppenheimer/shared`: the `usage.reported` session event and its payload
  (`usageReportedPayloadSchema`, `USAGE_REPORT_LIMITS`, `PLAN_LIMIT_WINDOWS`).
- `@oppenheimer/runner`: Claude Code and Codex sessions report tokens per
  model, calls and failures per tool and the plan's 5-hour and weekly
  readings, as running totals, once a minute.
- `@oppenheimer/api`: the `session_token_usage`, `session_tool_usage` and
  `plan_limit_sample` tables; usage reports are kept there, checked against
  the host, and never written to the session's log.
