---
"@oppenheimer/api": patch
---

An automation run whose cloud launch succeeded but was never recorded now ends up with its session, even when the automation was paused or deleted in between. Before, the run read as skipped while its agent kept working where nobody could see it.
