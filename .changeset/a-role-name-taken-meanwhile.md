---
"@oppenheimer/api": patch
---

Creating two roles with the same name at the same moment answers 409 `ROLE_002` for the second one, as it does when they come one after the other. It was an uncoded 500.
