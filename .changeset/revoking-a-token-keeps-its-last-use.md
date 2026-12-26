---
"@oppenheimer/api": patch
---

Revoking an API token no longer puts its last use back to an earlier time, and
two requests that revoke it at once keep the first time and announce it once.
