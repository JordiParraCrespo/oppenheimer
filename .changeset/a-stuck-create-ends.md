---
'@oppenheimer/runner': patch
---

Stopping or deleting a session that is still being created takes effect at
once, instead of waiting for its clone to finish. A session stopped that way
starts on its first task when it is restarted.
