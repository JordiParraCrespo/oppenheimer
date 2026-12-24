---
'@oppenheimer/agents-sdk': minor
'@oppenheimer/backend-agents': patch
---

The own loop retries a failed model call that showed nothing:
`FailoverPolicy` and `RetryFailoverPolicy` in `@oppenheimer/agents-sdk`
(a rate limit and a dropped connection up to four times, an overload up to
three, with doubling waits or until a rate limit lifts within a minute),
used by `OwnBotEngine`.
