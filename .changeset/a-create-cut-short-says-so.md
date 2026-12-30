---
'@oppenheimer/runner': patch
---

The log says a create was cut short when a stop or a close ended it, instead of
done. A create ended by a bug in the runner no longer leaves its terminal up.
