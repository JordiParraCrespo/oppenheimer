---
'@oppenheimer/api': patch
---

Handlers, listeners and jobs of hosts, the Inbox and projects read the time from the
injected `Clock` and hand that instant on, to the row's `updatedAt` too. A host's rename
or unpairing has one instant on its row and on its timeline.
