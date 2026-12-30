---
"@oppenheimer/api": patch
"@oppenheimer/backend-ddd": patch
---

Two requests deleting the same account at once record one deletion event, not two.
