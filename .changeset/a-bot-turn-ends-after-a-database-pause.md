---
"@oppenheimer/api": patch
"@oppenheimer/backend-ddd": patch
---

A bot no longer stops answering when the database is away for a moment as it
starts or ends a reply: for an hour it tries again, and goes on when the database
is back.
