---
"@oppenheimer/api": patch
"@oppenheimer/backend-cache": minor
---

The cache no longer serves a value loaded before its key was invalidated by
another replica: `del` leaves a stamp, and `getOrSet` stores a load only when
the stamp has not changed since it began. `set` now requires its TTL in
seconds, keys are built with `cacheKey<T>()` and carry the type they hold,
`undefined` is refused instead of stored as a broken entry, and a
counter's window no longer moves when its total comes back to the amount just
added. New: `acquireLock` (freed only by
its holder), `delIfEqual` and `setWithinLimit`. `issueSingleUseTicket` takes a
key builder instead of a prefix.

In the API: a session revoked while its copy is being refreshed stays revoked,
uploads sent at once cannot pass the waiting-files cap together, two requests
at once no longer spend one GitHub or ChatGPT refresh token, and a Redis outage no longer
deletes a person's GitHub grant, fails a pull request read, or reports a merge
GitHub made as failed. Stopping one bot turn no
longer fails the weather forecast another turn is waiting for.
