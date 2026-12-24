---
"@oppenheimer/api": patch
---

Processing a delivery writes its events in bounded multi-row inserts (500 rows a statement) instead of one insert per workspace and event: 201 events fanned out to 3 workspaces go from 607 statements to 6, with the same rows, notifications and order.
