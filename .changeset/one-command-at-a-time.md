---
'@oppenheimer/runner': patch
---

A session's commands now run one at a time, wherever they come from. Stopping a
session while it restarts no longer leaves its agent running, and choosing to
keep a session while a tab opens is no longer lost.
