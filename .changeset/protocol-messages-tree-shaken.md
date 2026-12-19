---
"@oppenheimer/shared": patch
---

The link's message union no longer has side effects, so a client that imports only the attach socket's schema (the console) no longer bundles every message on the link.
