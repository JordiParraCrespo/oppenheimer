---
'@oppenheimer/backend-core': minor
'@oppenheimer/api': patch
---

`ClockModule` binds `Clock` for the whole application. Whatever
needs the time in the API tokens module, and the nightly outbox purge, reads it
from there once and hands that instant on, so a token's lifetime, its place under the limit and its
issue time are of the same moment.
