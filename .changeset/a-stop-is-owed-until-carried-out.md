---
"@oppenheimer/api": patch
"@oppenheimer/frontend-consumer": patch
"@oppenheimer/web": patch
"@oppenheimer/cli": patch
---

Stopping a session holds when its host is offline or drops its connection. The stop is sent again when the host is back, so an agent no longer keeps working behind "Stopped", and a session stopped before its host started it does not start by itself: Restart starts it, with its first prompt. A session that reads stopped while its host still runs it goes back to running.
