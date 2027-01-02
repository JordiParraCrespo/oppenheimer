---
"@oppenheimer/api": patch
---

Scheduled mail goes out again for everybody when one person disconnects a Gmail
account that still had mail waiting, and routines that watch a mailbox wake
again. That mail is recorded as failed, and one that cannot be claimed no longer
stops the others.
