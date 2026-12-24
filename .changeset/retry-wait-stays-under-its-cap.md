---
"@oppenheimer/backend-engine": patch
---

A retried model call never waits longer than `maxDelayMs`: the spread is applied before the cap, not after it, so a 1 s cap no longer waits up to 1.2 s. A rate limit the provider dated still waits until its time, up to `maxWaitMs`.
