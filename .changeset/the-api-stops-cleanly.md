---
"@oppenheimer/api": minor
"@oppenheimer/backend-ddd": minor
"@oppenheimer/backend-core": minor
---

The API shuts down cleanly on `SIGTERM` and `SIGINT`: it refuses new
connections, finishes the requests it is answering for up to four seconds,
delivers the outbox batch it holds, then closes its queues, Redis and Postgres,
and exits after eight seconds whatever is left. `OutboxRelay.stop()` waits for
the current batch and leaves the rest of the backlog pending. Bull Board shows
every registered queue instead of 10 of 20. New shared readers for
repositories: `uniqueViolationOf` and `foreignKeyViolationOf`
(`@oppenheimer/backend-ddd/persistence`) name the constraint a refused write
broke, and `escapeLike` (`@oppenheimer/backend-core`) escapes a `LIKE` term.
